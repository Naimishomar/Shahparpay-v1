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

/** The AEPS choices for a retailer, set by the admin: one provider or both. */
export const AEPS_PROVIDERS = ['paysprint', 'icchhamati', 'both'];

// Retailers stored before the admin picked are on Icchhamati.
export const aepsProviderOf = (retailer) => retailer?.aepsProvider || 'icchhamati';

/** Whether the retailer may use this provider's AEPS. */
export const usesAepsProvider = (retailer, provider) => {
  const chosen = aepsProviderOf(retailer);
  return chosen === 'both' || chosen === provider;
};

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
export const paysprintKycDone = (retailer) =>
  usesAepsProvider(retailer, 'paysprint') && (retailer?.activeAepsPipes?.length ?? 0) > 0;

/** KYC verified on any provider the retailer is on. */
export const aepsKycDone = (retailer) =>
  (usesAepsProvider(retailer, 'icchhamati') && icchhamatiKycDone(retailer)) || paysprintKycDone(retailer);

/** Mongo filters for the same rule; a retailer never seen on either provider is pending. */
export const aepsKycDoneFilter = () => ({
  $or: [
    { aepsProvider: { $ne: 'paysprint' }, 'icchhamatiAeps.step': { $in: AEPS_KYC_DONE_STEPS } },
    { aepsProvider: { $in: ['paysprint', 'both'] }, 'activeAepsPipes.0': { $exists: true } },
  ],
});
export const aepsKycPendingFilter = () => ({ $nor: aepsKycDoneFilter().$or });

/** Fields aepsKycDone reads, for .select(). */
export const AEPS_KYC_FIELDS = 'aepsProvider activeAepsPipes icchhamatiAeps.step icchhamatiAeps.stepAt';
