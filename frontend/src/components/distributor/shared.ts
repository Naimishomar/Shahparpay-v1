import { useEffect, useState } from 'react';

// Same class strings as the redesigned retailer pages.
export const ACTIVE_BUTTON = 'btn-primary';
export const SILVER_TILE = 'icon-chip';
export const INPUT = 'w-full rounded-xl border bg-background px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none transition focus:border-zinc-400 focus:ring-4 focus:ring-zinc-400/15 dark:focus:border-zinc-500';
export const PRIMARY_BUTTON = `${ACTIVE_BUTTON} inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50`;
export const SECONDARY_BUTTON = 'inline-flex items-center gap-2 whitespace-nowrap rounded-xl border bg-card/70 backdrop-blur px-4 py-2.5 text-sm font-semibold text-foreground shadow-sm hover:bg-black/5 dark:hover:bg-white/10 transition-colors disabled:opacity-50';
export const LABEL = 'text-[11px] font-medium uppercase tracking-wider text-muted-foreground';
export const CARD = 'rounded-2xl border bg-card p-6 shadow-sm';

export const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
export const inrShort = (v: number) =>
    v >= 1e7 ? `₹${(v / 1e7).toFixed(2)}Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(2)}L` : v >= 1e3 ? `₹${(v / 1e3).toFixed(1)}K` : inr.format(v);

export const SERVICE_LABELS: Record<string, string> = {
    AEPS_WITHDRAWAL: 'AEPS Withdrawal',
    AEPS_DEPOSIT: 'AEPS Deposit',
    AADHAAR_PAY: 'Aadhaar Pay',
    UPI_CASH_WITHDRAWAL: 'UPI Cash Withdrawal',
    MATM: 'Micro ATM',
    DMT: 'DMT',
    DIRECT_PAYOUT: 'Direct Payout',
    RECHARGE: 'Recharge',
    BILL_PAYMENT: 'BBPS',
    PAN_CARD: 'PAN Card',
    STD_PAN_CARD: 'PAN Card',
    PAN_SERVICE: 'PAN Service',
    PAN_COUPON: 'PAN Coupon',
    ITR: 'ITR',
    GST_REGISTRATION: 'GST',
    PG_COLLECTION: 'Collections',
};
export const serviceLabel = (type: string) => SERVICE_LABELS[type] || type.replace(/_/g, ' ');

export const STATUS_PILL: Record<string, string> = {
    SUCCESS: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-500/20',
    FAILED: 'bg-red-500/10 text-red-700 dark:text-red-400 ring-red-500/20',
    REFUNDED: 'bg-sky-500/10 text-sky-700 dark:text-sky-400 ring-sky-500/20',
};
export const PENDING_PILL = 'bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-amber-500/20';

/** "3h ago", "2d ago" — for last-active columns where the exact time is noise. */
export const ago = (value?: string | null) => {
    if (!value) return 'Never';
    const mins = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return days < 30 ? `${days}d ago` : new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const daysSince = (value?: string | null) =>
    value ? Math.floor((Date.now() - new Date(value).getTime()) / 86400000) : Infinity;

/** Percent change vs the previous period; null when there is nothing to compare against. */
export const delta = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);

export type Totals = { earned: number; volume: number; count: number };
export type TrendPoint = Totals & { date: string };
export type ServiceRow = Totals & { type: string };

export type NetworkRetailer = Totals & {
    _id: string;
    name: string;
    retailerId?: string;
    businessName?: string;
    profilePicture?: string;
    isMerchantKycComplete?: boolean;
    icchhamatiAeps?: { step?: string | null; stepAt?: string | null } | null;
    createdAt: string;
    lastAt: string | null;
    lifetimeEarned: number;
    lastActiveAt: string | null;
};

export type RecentTxn = {
    _id: string;
    transactionId: string;
    type: string;
    amount: number;
    status: string;
    createdAt: string;
    commissions?: { distributorEarned?: number };
    retailer?: { _id: string; name: string; retailerId?: string } | null;
};

export type NetworkAnalytics = {
    days: number;
    totals: Totals & { activeRetailers: number; totalRetailers: number };
    previous: Totals;
    lifetimeEarned: number;
    trend: TrendPoint[];
    byService: ServiceRow[];
    retailers: NetworkRetailer[];
    recent: RecentTxn[];
};

export type RetailerPerformance = Omit<NetworkAnalytics, 'retailers' | 'totals'> & {
    totals: Totals & { activeRetailers: number };
    lastActiveAt: string | null;
};

/**
 * GET `url` (path + query) with the bearer token; refetches when it changes.
 * State is only set from the response, keyed by request, so `loading` is just
 * "the last result is for a different request". Previous data stays on screen
 * while the next request loads, so charts animate instead of blanking.
 * `reload()` refetches the same url.
 */
export function useApiGet<T>(token: string | null, url: string | null) {
    const [result, setResult] = useState<{ key: string | null; data: T | null; error: string }>({ key: null, data: null, error: '' });
    const [nonce, setNonce] = useState(0);
    const key = url ? `${url}#${nonce}` : null;

    useEffect(() => {
        if (!token || !url || !key) return;
        let cancelled = false;
        fetch(`${import.meta.env.VITE_BACKEND_URL}${url}`, { headers: { Authorization: `Bearer ${token}` } })
            .then((res) => res.json())
            .then((json) => {
                if (cancelled) return;
                setResult((prev) => json.success
                    ? { key, data: json.data, error: '' }
                    : { key, data: prev.data, error: json.message || 'Could not load data' });
            })
            .catch(() => !cancelled && setResult((prev) => ({ key, data: prev.data, error: 'Network error. Please try again.' })));
        return () => {
            cancelled = true;
        };
    }, [token, url, key]);

    return {
        data: result.data,
        loading: result.key !== key,
        error: result.key === key ? result.error : '',
        reload: () => setNonce((n) => n + 1),
    };
}

/** Distributor endpoints that take a `days` range. */
export function useDistributorData<T>(token: string | null, path: string | null, days: number) {
    return useApiGet<T>(token, path ? `${path}${path.includes('?') ? '&' : '?'}days=${days}` : null);
}

export const RANGES = [7, 30, 90] as const;


/* Tables in the admin and distributor portals: hairline rows, quiet heads, 20px side inset to match Panel. */
export const TABLE = 'w-full text-sm';
export const THEAD = 'border-b text-left text-[13px] text-muted-foreground';
export const TH = 'px-5 py-3 font-normal whitespace-nowrap';
export const TR = 'border-b last:border-0 transition-colors hover:bg-muted/50';
export const TD = 'px-5 py-3';

/* Controls in the admin and distributor portals, the public site's shapes on the portal tokens. */
export const FIELD = 'h-10 w-full rounded-[10px] border border-input bg-card px-3.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60';
export const BUTTON = 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50';
export const BUTTON_QUIET = 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50';
export const BUTTON_DANGER = 'inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border border-[var(--lp-danger-line)] bg-card px-4 text-sm font-medium text-[var(--lp-danger)] transition-colors hover:bg-[var(--lp-danger-soft)] disabled:cursor-not-allowed disabled:opacity-50';
/** Small icon-only button (row actions, pagination). */
export const ICON_BUTTON = 'inline-flex size-9 flex-none items-center justify-center rounded-lg border bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40';
