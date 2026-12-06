/**
 * Services a distributor can switch on or off per retailer. Keys match
 * backend/src/utils/services.js, which refuses a switched-off service.
 */
export const SERVICES = [
    { key: 'aeps', label: 'AEPS', hint: 'Cash withdrawal, deposit, Aadhaar Pay, UPI cash withdrawal' },
    { key: 'matm', label: 'Micro ATM', hint: 'Card withdrawals on a mATM device' },
    { key: 'dmt', label: 'DMT', hint: 'Domestic money transfer' },
    { key: 'payout', label: 'Direct Payout', hint: 'Pay any bank account' },
    { key: 'recharge', label: 'Recharge', hint: 'Mobile & DTH' },
    { key: 'bbps', label: 'BBPS', hint: 'Utility bill payments' },
    { key: 'collect', label: 'Collect Payments', hint: 'Payment links' },
    { key: 'pan', label: 'PAN Card', hint: 'PSA & PAN applications' },
    { key: 'itr', label: 'TaxSuite Filing', hint: 'Income tax returns' },
    { key: 'lead', label: 'Lead Generation', hint: 'Loans & credit cards' },
] as const;

export type ServiceKey = (typeof SERVICES)[number]['key'];

export const serviceLabel = (key: ServiceKey) => SERVICES.find((s) => s.key === key)?.label ?? key;

/** Admins and distributors are never gated; a retailer is unless switched off. */
export const isServiceEnabled = (
    user: { role?: string; disabledServices?: string[] } | null | undefined,
    key?: ServiceKey
) => !key || user?.role !== 'retailer' || !user.disabledServices?.includes(key);

/** AEPS choices for a retailer, set by the admin. Keys match backend/src/utils/services.js. */
export const AEPS_PROVIDERS = [
    { key: 'paysprint', label: 'PaySprint' },
    { key: 'icchhamati', label: 'Icchhamati' },
    { key: 'both', label: 'Both' },
] as const;

export type AepsProvider = (typeof AEPS_PROVIDERS)[number]['key'];

/** Retailers stored before the admin picked are on Icchhamati. */
export const aepsProviderOf = (user: { aepsProvider?: string } | null | undefined): AepsProvider =>
    AEPS_PROVIDERS.find((p) => p.key === user?.aepsProvider)?.key ?? 'icchhamati';

export const aepsProviderLabel = (user: { aepsProvider?: string } | null | undefined) =>
    ({ paysprint: 'PaySprint', icchhamati: 'Icchhamati', both: 'PaySprint + Icchhamati' })[aepsProviderOf(user)];

/** Whether the retailer may use this provider's AEPS ('both' allows either). */
export const usesAepsProvider = (user: { aepsProvider?: string } | null | undefined, provider: 'paysprint' | 'icchhamati') => {
    const chosen = aepsProviderOf(user);
    return chosen === 'both' || chosen === provider;
};

/** Icchhamati onboarding steps, as the backend records them, in retailer-facing words. */
export const AEPS_STEP_LABELS: Record<string, string> = {
    register: 'AEPS not started',
    pan: 'PAN verification pending',
    mobile: 'Mobile verification pending',
    email: 'Email verification pending',
    aadhaar: 'Aadhaar verification pending',
    bank: 'Bank verification pending',
    video: 'Video KYC pending',
    video_review: 'Video KYC under review',
    onboard: 'Activation pending',
    ekyc: 'Biometric eKYC pending',
    twofa: 'KYC verified',
    ready: 'KYC verified',
};

type WithAepsStep = {
    aepsProvider?: string;
    activeAepsPipes?: string[];
    icchhamatiAeps?: { step?: string | null; stepAt?: string | null } | null;
};

const icchhamatiDone = (r: WithAepsStep | null | undefined) => ['twofa', 'ready'].includes(String(r?.icchhamatiAeps?.step));
const paysprintDone = (r: WithAepsStep | null | undefined) => usesAepsProvider(r, 'paysprint') && (r?.activeAepsPipes?.length ?? 0) > 0;

/** Whether the retailer's AEPS KYC is done on any provider they are on. Same rule as the backend. */
export const aepsKycDone = (r: WithAepsStep | null | undefined) =>
    (usesAepsProvider(r, 'icchhamati') && icchhamatiDone(r)) || paysprintDone(r);

/** Where the retailer stands, for following up. A retailer never seen on a provider has not started. */
export const aepsStepLabel = (r: WithAepsStep | null | undefined) => {
    if (aepsKycDone(r)) return AEPS_STEP_LABELS.ready;
    if (!usesAepsProvider(r, 'icchhamati')) return 'PaySprint onboarding pending';
    return AEPS_STEP_LABELS[String(r?.icchhamatiAeps?.step)] || AEPS_STEP_LABELS.register;
};
