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
    { key: 'pan', label: 'PAN Card', hint: 'PSA & PAN applications' },
    { key: 'itr', label: 'TaxSuite Filing', hint: 'Income tax returns' },
    { key: 'lead', label: 'Lead Generation', hint: 'Loans & credit cards' },
] as const;

export type ServiceKey = (typeof SERVICES)[number]['key'];

export const serviceLabel = (key: ServiceKey) => SERVICES.find((s) => s.key === key)?.label ?? key;

/** The provider a retailer works on, set by the admin: exactly one. Keys match backend/src/utils/services.js. */
export const AEPS_PROVIDERS = [
    { key: 'paysprint', label: 'PaySprint' },
    { key: 'icchhamati', label: 'Icchhamati' },
    { key: 'fingpay', label: 'Fingpay' },
] as const;

export type AepsProvider = (typeof AEPS_PROVIDERS)[number]['key'];

/** Not chosen yet, or the retired 'both': Icchhamati. */
export const aepsProviderOf = (user: { aepsProvider?: string } | null | undefined): AepsProvider =>
    user?.aepsProvider === 'paysprint' || user?.aepsProvider === 'fingpay' ? user.aepsProvider : 'icchhamati';

/** Whether the retailer is on this provider. */
export const usesAepsProvider = (user: { aepsProvider?: string } | null | undefined, provider: AepsProvider) =>
    aepsProviderOf(user) === provider;

/** A PaySprint retailer's services; everything else is Icchhamati's. Matches PAYSPRINT_SERVICES on the backend. */
export const PAYSPRINT_SERVICES: ServiceKey[] = ['aeps', 'matm', 'pan', 'itr', 'lead'];
export const FINGPAY_SERVICES: ServiceKey[] = ['aeps', 'matm', 'recharge', 'bbps', 'pan', 'itr'];

/** The retailer's two wallets go by their provider's names. */
export const walletNames = (user: { role?: string; aepsProvider?: string } | null | undefined) =>
    user?.role === 'retailer' && usesAepsProvider(user, 'paysprint')
        ? { aeps: 'AEPS Wallet', main: 'Main Wallet' }
        : { aeps: 'Trade Wallet', main: 'Utility Wallet' };

/** Admins and distributors are never gated; a retailer only for their provider's services, unless switched off. */
export const isServiceEnabled = (
    user: { role?: string; disabledServices?: string[]; aepsProvider?: string } | null | undefined,
    key?: ServiceKey
) =>
    !key ||
    user?.role !== 'retailer' ||
    ((!usesAepsProvider(user, 'paysprint') || PAYSPRINT_SERVICES.includes(key)) &&
        (!usesAepsProvider(user, 'fingpay') || FINGPAY_SERVICES.includes(key)) && !user.disabledServices?.includes(key));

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
    fingpayAeps?: { step?: string | null; stepAt?: string | null } | null;
};

const icchhamatiDone = (r: WithAepsStep | null | undefined) => ['twofa', 'ready'].includes(String(r?.icchhamatiAeps?.step));
const paysprintDone = (r: WithAepsStep | null | undefined) => usesAepsProvider(r, 'paysprint') && (r?.activeAepsPipes?.length ?? 0) > 0;
const fingpayDone = (r: WithAepsStep | null | undefined) => usesAepsProvider(r, 'fingpay') && ['twofa', 'ready'].includes(String(r?.fingpayAeps?.step));

/** Whether the retailer's AEPS KYC is done on any provider they are on. Same rule as the backend. */
export const aepsKycDone = (r: WithAepsStep | null | undefined) =>
    (usesAepsProvider(r, 'icchhamati') && icchhamatiDone(r)) || fingpayDone(r) || paysprintDone(r);

/** Where the retailer stands, for following up. A retailer never seen on a provider has not started. */
export const aepsStepLabel = (r: WithAepsStep | null | undefined) => {
    if (aepsKycDone(r)) return AEPS_STEP_LABELS.ready;
    if (usesAepsProvider(r, 'paysprint')) return 'PaySprint onboarding pending';
    if (usesAepsProvider(r, 'fingpay')) return AEPS_STEP_LABELS[String(r?.fingpayAeps?.step)] || AEPS_STEP_LABELS.register;
    return AEPS_STEP_LABELS[String(r?.icchhamatiAeps?.step)] || AEPS_STEP_LABELS.register;
};
