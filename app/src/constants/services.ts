/**
 * Services a distributor can switch on or off per retailer. Keys match
 * backend/src/utils/services.js, which refuses a switched-off service.
 */
export const SERVICE_LABELS = {
  aeps: 'AEPS',
  matm: 'Micro ATM',
  dmt: 'DMT',
  recharge: 'Recharge',
  bbps: 'BBPS',
  collect: 'Collect Payments',
  pan: 'PAN Card',
  itr: 'TaxSuite Filing',
  lead: 'Lead Generation',
} as const;

export type ServiceKey = keyof typeof SERVICE_LABELS;

/** The switches shown when onboarding a retailer; mirrors frontend/src/lib/services.ts. */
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

/** Which service each navigator route belongs to. Routes not listed are never gated. */
export const ROUTE_SERVICE: Record<string, ServiceKey> = {
  AEPS: 'aeps',
  UpiCashWithdrawal: 'aeps',
  PipeStatus: 'aeps',
  KycStatus: 'aeps',
  PaysprintWallet: 'aeps',
  MATM: 'matm',
  DMT: 'dmt',
  Recharge: 'recharge',
  BBPS: 'bbps',
  BbpsService: 'bbps',
  PAN: 'pan',
  ITR: 'itr',
  LeadGeneration: 'lead',
};

/** PaySprint's bank pipes and merchant KYC mean nothing to a retailer on Icchhamati AEPS. */
const PAYSPRINT_ONLY_ROUTES = ['PipeStatus', 'KycStatus', 'PaysprintWallet'];
/** UPI cash withdrawal runs on the Icchhamati outlet. */
const ICCHHAMATI_ONLY_ROUTES = ['UpiCashWithdrawal'];

/** Admins and distributors are never gated; a retailer is unless switched off. */
export const isRouteEnabled = (
  user: { role?: string; disabledServices?: string[]; aepsProvider?: string } | null | undefined,
  route: string
) => {
  const key = ROUTE_SERVICE[route];
  if (!key || user?.role !== 'retailer') return true;
  if (PAYSPRINT_ONLY_ROUTES.includes(route) && !usesAepsProvider(user, 'paysprint')) return false;
  if (ICCHHAMATI_ONLY_ROUTES.includes(route) && !usesAepsProvider(user, 'icchhamati')) return false;
  return !user.disabledServices?.includes(key);
};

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

/** Whether the retailer may use this provider's AEPS ('both' allows either). */
export const usesAepsProvider = (
  user: { aepsProvider?: string } | null | undefined,
  provider: 'paysprint' | 'icchhamati'
) => {
  const chosen = aepsProviderOf(user);
  return chosen === 'both' || chosen === provider;
};

/** Icchhamati onboarding steps, as the backend records them, in plain words. */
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
  icchhamatiAeps?: { step?: string | null } | null;
};

const icchhamatiDone = (r: WithAepsStep | null | undefined) => ['twofa', 'ready'].includes(String(r?.icchhamatiAeps?.step));
const paysprintDone = (r: WithAepsStep | null | undefined) =>
  usesAepsProvider(r, 'paysprint') && (r?.activeAepsPipes?.length ?? 0) > 0;

/** Whether the retailer's AEPS KYC is done on any provider they are on. Same rule as the backend. */
export const aepsKycDone = (r: WithAepsStep | null | undefined) =>
  (usesAepsProvider(r, 'icchhamati') && icchhamatiDone(r)) || paysprintDone(r);

/** Where the retailer stands, for following up. A retailer never seen on a provider has not started. */
export const aepsStepLabel = (r: WithAepsStep | null | undefined) => {
  if (aepsKycDone(r)) return AEPS_STEP_LABELS.ready;
  if (!usesAepsProvider(r, 'icchhamati')) return 'PaySprint onboarding pending';
  return AEPS_STEP_LABELS[String(r?.icchhamatiAeps?.step)] || AEPS_STEP_LABELS.register;
};
