import { SERVICES, usesAepsProvider, providerOffers } from '../utils/services.js';
import Setting from '../models/setting.model.js';

// Services the admin has switched off for everyone (provider down, maintenance).
// Kept in memory so the check stays synchronous: loaded at startup, replaced on every write.
// ponytail: per process; a second API instance would need to re-read on change.
let platformOff = [];
export const getPlatformDisabled = () => platformOff;
export const setPlatformDisabled = (list) => { platformOff = list; };
export const loadPlatformDisabled = async () => {
  const doc = await Setting.findOne({ key: 'disabledServices' }).lean();
  platformOff = Array.isArray(doc?.value) ? doc.value : [];
};

/**
 * Refuses a retailer's request for a service their distributor has switched
 * off. Runs after authMiddlewares, which has already loaded the retailer.
 *
 * `service` is a key, or a function of the request for routers that serve two
 * services (recharge vs BBPS). Reads (GET) pass so history stays viewable.
 */
export const requireService = (service) => (req, res, next) => {
  if (req.method === 'GET' || req.user?.role !== 'retailer') return next();
  const key = typeof service === 'function' ? service(req) : service;
  if (key && platformOff.includes(key)) {
    return res.status(503).json({
      success: false,
      code: 'SERVICE_PAUSED',
      message: `${SERVICES[key]} is temporarily unavailable. Please try again later.`,
    });
  }
  if (key && !providerOffers(req.user, key)) {
    return res.status(403).json({
      success: false,
      code: 'SERVICE_NOT_ON_PROVIDER',
      message: `${SERVICES[key]} is not available on your account.`,
    });
  }
  if (key && req.user.disabledServices?.includes(key)) {
    return res.status(403).json({
      success: false,
      code: 'SERVICE_DISABLED',
      message: `${SERVICES[key]} is not enabled for your account. Please contact your distributor.`,
    });
  }
  return next();
};

/**
 * Refuses a retailer's request to a provider they are not on (distributors and
 * admins pass: they have no provider).
 */
export const requireAepsProvider = (provider) => (req, res, next) => {
  if (req.user?.role !== 'retailer' || usesAepsProvider(req.user, provider)) return next();
  return res.status(403).json({
    success: false,
    code: 'AEPS_PROVIDER_MISMATCH',
    message: 'This AEPS service is not enabled for your account. Please reload the AEPS page.',
  });
};

/**
 * PaySprint AEPS, money and onboarding: retailers on PaySprint only, and only
 * for themselves. Several PaySprint handlers read `merchantcode` from the body
 * (and PaySprint acts on whatever code it is sent), so it is overwritten with
 * the caller's own: one retailer can never run 2FA, eKYC or a charge under
 * another's merchant code. Distributors and admins have no PaySprint AEPS.
 */
export const requirePaysprintRetailer = (req, res, next) => {
  if (req.user?.role !== 'retailer' || !req.user.retailerId || !usesAepsProvider(req.user, 'paysprint')) {
    return res.status(403).json({
      success: false,
      code: 'AEPS_PROVIDER_MISMATCH',
      message: 'PaySprint AEPS is not enabled for your account.',
    });
  }
  if (req.body && typeof req.body === 'object') req.body.merchantcode = req.user.retailerId;
  return next();
};
