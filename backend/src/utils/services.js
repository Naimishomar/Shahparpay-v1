/**
 * Services a distributor can switch on or off per retailer. Keep in sync with
 * frontend/src/lib/services.ts and app/src/constants/services.ts — each UI
 * hides a switched-off service, and requireService() below refuses it here.
 */
export const SERVICES = {
  aeps: 'AEPS',
  matm: 'Micro ATM',
  dmt: 'DMT',
  payout: 'Direct Payout',
  recharge: 'Recharge',
  bbps: 'BBPS',
  collect: 'Collect Payments',
  pan: 'PAN Card',
  itr: 'TaxSuite Filing',
  lead: 'Lead Generation',
};

export const SERVICE_KEYS = Object.keys(SERVICES);

/** Accepts an array or a JSON string (multipart bodies); drops anything unknown. */
export const parseDisabledServices = (value) => {
  let list = value;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list)) return null;
  return [...new Set(list.filter((key) => SERVICE_KEYS.includes(key)))];
};

/**
 * The provider a retailer works on, set by the admin: exactly one. A retailer
 * never works on both, so their two wallets only ever hold one provider's money.
 */
export const AEPS_PROVIDERS = ['paysprint', 'icchhamati', 'fingpay'];

// Not chosen yet, or the retired 'both': Icchhamati.
export const aepsProviderOf = (retailer) =>
  retailer?.aepsProvider === 'paysprint' || retailer?.aepsProvider === 'fingpay'
    ? retailer.aepsProvider
    : 'icchhamati';

/** Whether the retailer is on this provider. */
export const usesAepsProvider = (retailer, provider) => aepsProviderOf(retailer) === provider;

/**
 * What a PaySprint retailer gets: AEPS (balance enquiry, cash withdrawal, mini
 * statement, cash deposit), PaySprint Micro ATM, PAN, TaxSuite and Lead
 * Generation. Everything else is Icchhamati's and is refused for them.
 * An Icchhamati retailer keeps every service.
 */
export const PAYSPRINT_SERVICES = ['aeps', 'matm', 'pan', 'itr', 'lead'];
/** Fingpay retailers get AEPS, UPI Cash Withdrawal, Fingpay Micro ATM, Recharge, BBPS, PAN and TaxSuite Filing. */
export const FINGPAY_SERVICES = ['aeps', 'matm', 'recharge', 'bbps', 'pan', 'itr'];

/** Whether the provider offers this service to the retailer. */
export const providerOffers = (retailer, key) =>
  (!usesAepsProvider(retailer, 'paysprint') || PAYSPRINT_SERVICES.includes(key)) &&
  (!usesAepsProvider(retailer, 'fingpay') || FINGPAY_SERVICES.includes(key));

/** null for anything that is not a known provider. */
export const parseAepsProvider = (value) => (AEPS_PROVIDERS.includes(value) ? value : null);

/**
 * The body of a retailer services update: either field may be sent alone.
 * Returns `{ set, summary }` for the $set and the activity log, or `{ error }`.
 */
export const parseServicesUpdate = (body = {}) => {
  const set = {};
  const summary = [];
  if (body.disabledServices !== undefined) {
    const disabledServices = parseDisabledServices(body.disabledServices);
    if (!disabledServices) return { error: 'Invalid services list' };
    set.disabledServices = disabledServices;
    summary.push(disabledServices.length ? `Switched off: ${disabledServices.join(', ')}` : 'All services switched on');
  }
  if (body.aepsProvider !== undefined) {
    const aepsProvider = parseAepsProvider(body.aepsProvider);
    if (!aepsProvider) return { error: 'Invalid AEPS provider' };
    set.aepsProvider = aepsProvider;
    summary.push(`AEPS provider: ${aepsProvider}`);
  }
  if (!summary.length) return { error: 'Nothing to update' };
  return { set, summary: summary.join('; ') };
};

/**
 * Icchhamati onboarding steps after which the merchant's KYC is done: what is
 * left is only the daily login.
 */
export const AEPS_KYC_DONE_STEPS = ['twofa', 'ready'];

/** Done on Icchhamati (step), or on PaySprint (at least one bank pipe active). */
export const icchhamatiKycDone = (retailer) => AEPS_KYC_DONE_STEPS.includes(retailer?.icchhamatiAeps?.step);
export const fingpayKycDone = (retailer) => AEPS_KYC_DONE_STEPS.includes(retailer?.fingpayAeps?.step);
export const paysprintKycDone = (retailer) =>
  usesAepsProvider(retailer, 'paysprint') && (retailer?.activeAepsPipes?.length ?? 0) > 0;

/** KYC verified on any provider the retailer is on. */
export const aepsKycDone = (retailer) =>
  (usesAepsProvider(retailer, 'icchhamati') && icchhamatiKycDone(retailer)) ||
  (usesAepsProvider(retailer, 'fingpay') && fingpayKycDone(retailer)) || paysprintKycDone(retailer);

/** Mongo filters for the same rule; a retailer never seen on either provider is pending. */
export const aepsKycDoneFilter = () => ({
  $or: [
    { aepsProvider: { $nin: ['paysprint', 'fingpay'] }, 'icchhamatiAeps.step': { $in: AEPS_KYC_DONE_STEPS } },
    { aepsProvider: 'fingpay', 'fingpayAeps.step': { $in: AEPS_KYC_DONE_STEPS } },
    { aepsProvider: 'paysprint', 'activeAepsPipes.0': { $exists: true } },
  ],
});
export const aepsKycPendingFilter = () => ({ $nor: aepsKycDoneFilter().$or });

/** Fields aepsKycDone reads, for .select(). */
export const AEPS_KYC_FIELDS = 'aepsProvider activeAepsPipes icchhamatiAeps.step icchhamatiAeps.stepAt fingpayAeps.step fingpayAeps.stepAt';
