import {
    Banknote, Smartphone, Fingerprint, Building2, Receipt, Wallet, QrCode, IndianRupee, Users, CreditCard, FileText,
    CalendarDays, ChevronDown, ArrowUpRight, ShieldAlert, Inbox,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from '@/components/animate-ui/components/radix/popover';
import { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { isServiceEnabled } from '../lib/services';
import { useNavigate } from 'react-router-dom';
import MerchantKycModal from '../components/MerchantKycModal';
import { usesAepsProvider } from '../lib/services';
import { toast } from "sonner";
import Counter from '../components/Counter';
import { Meteors } from '../components/ui/meteors';
import PortalSpotlight from '../components/PortalSpotlight';
import ShinyText from '../components/ShinyText';
import GlareHover from '../components/GlareHover';
import { Tilt, TiltContent } from '../components/animate-ui/primitives/effects/tilt';
import { ARRIVE, TRAVEL } from '../components/landing/beats';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Shine } from '@/components/animate-ui/primitives/effects/shine';
import { Magnetic } from '@/components/animate-ui/primitives/effects/magnetic';
import { AutoHeight } from '@/components/animate-ui/primitives/effects/auto-height';
import { Progress } from '@/components/animate-ui/components/radix/progress';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });

// toISOString() is UTC, so before 05:30 IST it names yesterday. Format locally.
const ymd = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Every service has its own soft pastel tint: the whole stat card, and the icon
// tile wherever that service appears (quick actions, recent activity).
const accent = (tint: string) => ({ card: tint, tile: `${tint} ring-1 ring-black/5 dark:ring-white/10` });
const ACCENTS = {
    blue: accent('tint-sky'),
    violet: accent('tint-lavender'),
    emerald: accent('tint-lime'),
    orange: accent('tint-peach'),
    pink: accent('tint-butter'),
    cyan: accent('tint-mint'),
    lilac: accent('tint-lilac'),
} as const;

const QUICK_ACTIONS = [
    { title: 'AEPS Services', hint: 'Cash withdrawal & inquiry', url: '/aeps', service: 'aeps' as const, icon: Fingerprint, accent: 'emerald' },
    { title: 'UPI Cash Withdrawal', hint: 'Customer pays by UPI QR', url: '/upi-cash-withdrawal', service: 'aeps' as const, provider: 'upi' as const, icon: QrCode, accent: 'cyan' },
    { title: 'Lead Generation', hint: 'Credit cards & loans', url: '/lead-generation', service: 'lead' as const, icon: Users, accent: 'violet' },
    { title: 'PAN Card', hint: 'Apply NSDL PAN', url: '/pan', service: 'pan' as const, icon: CreditCard, accent: 'orange' },
    { title: 'TaxSuite Filing', hint: 'Income tax return', url: '/itr', service: 'itr' as const, icon: FileText, accent: 'blue' },
] as const;

const STATUS_PILL: Record<string, string> = {
    SUCCESS: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-500/20',
    FAILED: 'bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-rose-500/20',
};
const PENDING_PILL = 'bg-amber-500/10 text-amber-700 dark:text-amber-400 ring-amber-500/20';

const SALE_ICON: Record<string, typeof Banknote> = {
    'DMT': Banknote,
    'AEPS': Fingerprint,
    'Trade Wallet Settlement': Building2,
    'Direct Payout': Building2,
    'Wallet Topup': Wallet,
    'Recharge / BBPS': Smartphone,
};

// Same accents as the stat cards, so a sale's icon matches its service's card.
const SALE_ACCENT: Record<string, keyof typeof ACCENTS> = {
    'DMT': 'blue',
    'AEPS': 'emerald',
    'Trade Wallet Settlement': 'orange',
    'Direct Payout': 'orange',
    'Wallet Topup': 'cyan',
    'Recharge / BBPS': 'violet',
};

const greeting = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

/** Bucket i of `n` evenly splitting [start, end] — mirrors the backend's binning. */
const bucketLabel = (start: Date, end: Date, i: number, n: number) => {
    // `end` is 23:59:59.999; +1ms makes buckets land on whole hours (20:00, not 19:59).
    const span = end.getTime() + 1 - start.getTime();
    const at = (k: number) => new Date(start.getTime() + (span * k) / n);
    const short = span <= 2 * 86400000;
    const fmt = (d: Date) => short
        ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
        : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
    return { from: fmt(at(i)), to: fmt(at(i + 1)), edge: fmt(at(i)) };
};

/**
 * Volume trend over the selected range, one point per backend bucket. Paths
 * animate between datasets, and hovering shows each bucket's amount.
 */
const VolumeChart = ({ points, start, end }: { points: number[]; start: Date; end: Date }) => {
    const [hover, setHover] = useState<number | null>(null);
    const W = 600, H = 120, n = points.length;
    const max = Math.max(...points, 0);
    const px = (i: number) => (i / Math.max(n - 1, 1)) * W;
    const py = (v: number) => H - 8 - (max > 0 ? v / max : 0) * (H - 24);
    // Straight segments: each bucket rises to a sharp, conical peak.
    const line = points.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(' ');
    const morph = { transition: 'd 700ms cubic-bezier(.2,.8,.2,1)' };

    const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        setHover(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
    };
    const tip = hover === null ? null : bucketLabel(start, end, hover, n);
    const pct = (i: number) => `${(px(i) / W) * 100}%`;

    return (
        <div className="relative">
            <div className="relative h-32 cursor-crosshair" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
                <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
                    <defs>
                        {/* White on the hero banner. */}
                        <linearGradient id="dash-line-stroke" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor="currentColor" stopOpacity="0.75" />
                            <stop offset="100%" stopColor="currentColor" />
                        </linearGradient>
                        <linearGradient id="dash-line-fill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="currentColor" stopOpacity="0.3" />
                            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                        </linearGradient>
                        {/* The line draws itself in once, left to right; later data morphs in place. */}
                        <clipPath id="dash-line-reveal">
                            <motion.rect x="0" y="0" height={H} initial={{ width: 0 }} animate={{ width: W }} transition={{ duration: 1.4, ease: ARRIVE, delay: 0.25 }} />
                        </clipPath>
                    </defs>
                    <g clipPath="url(#dash-line-reveal)">
                        <path d={`${line} L${W},${H} L0,${H} Z`} fill="url(#dash-line-fill)" style={morph} />
                        <path d={line} fill="none" stroke="url(#dash-line-stroke)" strokeWidth="2.5" strokeLinejoin="miter" strokeMiterlimit="20" vectorEffect="non-scaling-stroke" style={morph} />
                    </g>
                </svg>
                {hover !== null && tip && (
                    <>
                        <div className="pointer-events-none absolute inset-y-0 w-px bg-white/50 transition-[left] duration-200 ease-out" style={{ left: pct(hover) }} />
                        <div
                            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#D9CCFF] shadow transition-[left,top] duration-200 ease-out"
                            style={{ left: pct(hover), top: `${(py(points[hover]) / H) * 100}%` }}
                        />
                        <div
                            className={`pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border bg-popover/95 text-popover-foreground backdrop-blur px-3 py-1.5 text-xs shadow-lg transition-[left] duration-200 ease-out ${hover > n / 2 ? '-translate-x-full -ml-3' : 'ml-3'}`}
                            style={{ left: pct(hover) }}
                        >
                            <p className="text-muted-foreground">{tip.from} – {tip.to}</p>
                            <p className="font-semibold tabular-nums">{inr.format(points[hover])}</p>
                        </div>
                    </>
                )}
            </div>
            <div className="mt-1 flex justify-between px-1 text-[11px] text-white/70 tabular-nums">
                {[0, Math.floor(n / 2), n].map((k) => (
                    <span key={k}>{bucketLabel(start, end, k, n).edge}</span>
                ))}
            </div>
        </div>
    );
};

const Skeleton = ({ className = '' }: { className?: string }) => (
    <div className={`animate-pulse rounded-md bg-black/10 dark:bg-white/10 ${className}`} />
);

const Dashboard = () => {
    const navigate = useNavigate();
    const reduceMotion = useReducedMotion();
    const { token, user } = useAuth();
    const [stats, setStats] = useState<any>(null);
    const [recentSales, setRecentSales] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [dateRangeText, setDateRangeText] = useState('Today');
    const [popoverOpen, setPopoverOpen] = useState(false);
    const [tempDateType, setTempDateType] = useState('Today');
    const [customStart, setCustomStart] = useState('');
    const [customEnd, setCustomEnd] = useState('');
    const [kycLoading, setKycLoading] = useState(false);
    const [showMerchantKycModal, setShowMerchantKycModal] = useState(false);

    const [range, setRange] = useState(() => ({ start: ymd(new Date()), end: ymd(new Date()) }));
    // After the first list has unrolled, only genuinely new sales animate in.
    const listShown = useRef(false);

    // `silent` refreshes swap numbers in place so the chart animates instead of blinking to skeletons.
    const fetchStats = async (start?: string, end?: string, silent = false) => {
        if (!token) return;
        try {
            if (!silent) setLoading(true);
            let url = `${import.meta.env.VITE_BACKEND_URL}/api/dashboard/retailer`;
            if (start && end) {
                url += `?startDate=${start}&endDate=${end}`;
            }
            const res = await axios.get(url, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (res.data.success) {
                setStats(res.data.data.stats);
                setRecentSales(res.data.data.recentSales);
            }
        } catch (error) {
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    // Keep the dashboard live: poll, and refresh as soon as any page reports a wallet change.
    const refreshRef = useRef(() => {});
    useEffect(() => {
        refreshRef.current = () => fetchStats(range.start, range.end, true);
        fetchStats(range.start, range.end);
    }, [token, range]);
    useEffect(() => {
        const refresh = () => { if (document.visibilityState === 'visible') refreshRef.current(); };
        const timer = window.setInterval(refresh, 5 * 60000);
        window.addEventListener('wallet-updated', refresh);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('wallet-updated', refresh);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, []);

    const applyDateFilter = () => {
        const today = new Date();
        let start = new Date();
        let end = new Date();

        if (tempDateType === 'Custom Range') {
            if (!customStart || !customEnd) return; // Prevent apply if missing dates
            setDateRangeText(tempDateType);
            setRange({ start: customStart, end: customEnd });
            setPopoverOpen(false);
            return;
        }
        switch (tempDateType) {
            case 'Today':
                break;
            case 'Yesterday':
                start.setDate(today.getDate() - 1);
                end.setDate(today.getDate() - 1);
                break;
            case 'Last 7 Days':
                start.setDate(today.getDate() - 7);
                break;
            case 'Last 30 Days':
                start.setDate(today.getDate() - 30);
                break;
            case 'This Month':
                start = new Date(today.getFullYear(), today.getMonth(), 1);
                break;
            case 'Last Month':
                start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
                end = new Date(today.getFullYear(), today.getMonth(), 0);
                break;
        }

        setDateRangeText(tempDateType);
        setRange({ start: ymd(start), end: ymd(end) });
        setPopoverOpen(false);
    };

    const handleCompleteKyc = async () => {
        if (!token || !user) return;
        try {
            setKycLoading(true);
            const res = await axios.post(`${import.meta.env.VITE_BACKEND_URL}/api/auth/paysprint/get-onboard-url`, {
                merchantId: user.id || user._id,
                isNew: "1",
                callbackUrl: window.location.origin + "/dashboard"
            }, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (res.data.success) {
                if (res.data.alreadyOnboarded) {
                    setShowMerchantKycModal(true);
                } else if (res.data.url) {
                    window.open(res.data.url, '_blank');
                } else {
                    toast.error("Invalid KYC URL returned.");
                }
            } else {
                toast.error(res.data.message || "Failed to fetch KYC URL");
            }
        } catch (error: any) {
            console.error(error);
            toast.error(error.response?.data?.message || "Failed to fetch KYC URL");
        } finally {
            setKycLoading(false);
        }
    };

    const volume = Number(stats?.TotalTransactionsAmount) || 0;
    const rangeLabel = dateRangeText === 'Custom Range' && customStart && customEnd
        ? `${customStart} → ${customEnd}`
        : dateRangeText;
    const firstName = String(user?.name || '').trim().split(/\s+/)[0];

    return (
        <div className="space-y-6">
            {user?.role === 'retailer' && usesAepsProvider(user, 'paysprint') && !user.activeAepsPipes?.length && (
                <div className="flex flex-col sm:flex-row sm:items-center gap-4 justify-between rounded-2xl border border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-4 text-amber-900 dark:text-amber-100">
                    <div className="flex items-start gap-3">
                        <div className="rounded-xl bg-amber-500/15 p-2 text-amber-600 dark:text-amber-400">
                            <ShieldAlert className="h-5 w-5" />
                        </div>
                        <div>
                            <p className="font-semibold">KYC pending</p>
                            <p className="text-sm opacity-80">Complete your KYC via PaySprint to activate all services.</p>
                        </div>
                    </div>
                    <button
                        onClick={handleCompleteKyc}
                        disabled={kycLoading}
                        className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-amber-500/30 hover:bg-amber-600 disabled:opacity-50"
                    >
                        {kycLoading ? 'Loading...' : 'Complete KYC'}
                    </button>
                </div>
            )}

            {/* Hero */}
            <section className="relative overflow-hidden rounded-3xl hero-panel p-6 md:p-8">
                {/* Aceternity Meteors: violet streaks fall slowly behind the figures. */}
                <Meteors number={16} className="bg-[#7C6BD6]/70 shadow-none before:from-[#7C6BD6]/60" />

                <div className="relative flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                        <p className="text-sm font-medium text-white/80">
                            <ShinyText text={`${greeting()}${firstName ? `, ${firstName}` : ''}`} color="rgb(22 20 46 / 0.8)" shineColor="#7C6BD6" speed={2.6} delay={3} /> <span className="stage-wave" aria-hidden>👋</span>
                        </p>
                        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-white/75">
                            Transaction volume · {rangeLabel}
                        </p>
                        {loading && !stats ? (
                            <Skeleton className="mt-2 h-11 w-56 bg-white/25" />
                        ) : (
                            <h1 className="mt-1 text-4xl md:text-5xl font-bold tracking-tight tabular-nums text-white">
                                <Counter value={volume} locale="en-IN" prefix="₹" decimals={2} fontSize="1em" />
                            </h1>
                        )}
                        {loading && !stats ? <Skeleton className="mt-2 h-4 w-28 bg-white/25" /> : (
                            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-white/80">
                                <Users className="h-3.5 w-3.5" />
                                <span className="font-semibold tabular-nums text-white"><Counter value={Number(stats?.TotalCustomers) || 0} locale="en-IN" fontSize="1em" /></span> customers served
                            </p>
                        )}
                    </div>

                    <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
                        <PopoverTrigger asChild>
                            <button className="self-start flex items-center gap-2 rounded-xl border border-white/25 bg-white/15 backdrop-blur px-4 py-2 text-sm font-medium text-white hover:bg-white/25">
                                <CalendarDays className="h-4 w-4 text-white/80" />
                                {rangeLabel}
                                <ChevronDown className="h-4 w-4 text-white/80" />
                            </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-60 p-2 rounded-2xl bg-popover border-border shadow-xl" align="end">
                            {/* animate-ui AutoHeight: picking Custom Range grows the panel instead of jumping. */}
                            <AutoHeight deps={[tempDateType]} transition={reduceMotion ? { duration: 0 } : undefined}>
                            <div className="flex flex-col space-y-1">
                                {['Today', 'Yesterday', 'Last 7 Days', 'Last 30 Days', 'This Month', 'Last Month', 'Custom Range'].map((type) => (
                                    <button
                                        key={type}
                                        onClick={() => setTempDateType(type)}
                                        className={`relative px-3 py-2 text-sm text-left rounded-lg transition-colors ${tempDateType === type ? 'text-brand font-semibold' : 'text-foreground hover:bg-black/5 dark:hover:bg-white/10'}`}
                                    >
                                        {tempDateType === type && <motion.span layoutId="dash-range-pick" className="absolute inset-0 rounded-lg bg-primary/10" transition={{ duration: 0.35, ease: TRAVEL }} />}
                                        <span className="relative">{type}</span>
                                    </button>
                                ))}

                                {tempDateType === 'Custom Range' && (
                                    <div className="flex flex-col gap-2 mt-2 p-2 bg-black/5 dark:bg-white/5 rounded-lg">
                                        <label className="flex flex-col gap-1 text-xs text-muted-foreground font-medium">
                                            Start date
                                            <input type="date" className="text-sm p-1.5 rounded-md border bg-background text-foreground" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
                                        </label>
                                        <label className="flex flex-col gap-1 text-xs text-muted-foreground font-medium">
                                            End date
                                            <input type="date" className="text-sm p-1.5 rounded-md border bg-background text-foreground" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
                                        </label>
                                    </div>
                                )}

                                <div className="flex items-center gap-2 mt-2 pt-2 border-t border-border">
                                    <button onClick={applyDateFilter} className="flex-1 px-4 py-1.5 text-sm btn-primary rounded-lg font-medium">Apply</button>
                                    <button onClick={() => setPopoverOpen(false)} className="flex-1 px-4 py-1.5 text-sm font-medium text-foreground hover:bg-black/5 dark:hover:bg-white/10 rounded-lg">Cancel</button>
                                </div>
                            </div>
                            </AutoHeight>
                        </PopoverContent>
                    </Popover>
                </div>

                <div className="relative mt-6">
                    {loading && !stats ? <Skeleton className="h-32 w-full bg-white/20" /> : (
                        <VolumeChart
                            points={stats?.graphData?.length ? stats.graphData : new Array(12).fill(0)}
                            start={new Date(stats?.graphRange?.start || `${range.start}T00:00:00+05:30`)}
                            end={new Date(stats?.graphRange?.end || `${range.end}T23:59:59.999+05:30`)}
                        />
                    )}
                </div>
            </section>

            {/* Stat cards: rows of 4 / 4 (volume and customers live in the hero) */}
            {(() => {
                const service = (title: string, key: string, icon: typeof Banknote, accent: keyof typeof ACCENTS) => {
                    const value = Number(stats?.[key]) || 0;
                    return { title, icon, accent, amount: value, share: volume > 0 ? Math.round((value / volume) * 100) : 0 };
                };
                const plain = (title: string, amount: number, hint: string, icon: typeof Banknote, accent: keyof typeof ACCENTS) =>
                    ({ title, icon, accent, amount, hint });
                const rows = [
                    [
                        service('Total Success DMT', 'DMT', Banknote, 'blue'),
                        service('Total Success Recharge', 'RECHARGE', Smartphone, 'violet'),
                        service('Total Success AEPS', 'AEPS_WITHDRAWAL', Fingerprint, 'emerald'),
                        service('Total Success Payout', 'AEPS_SETTLEMENT', Building2, 'orange'),
                    ],
                    [
                        service('Total Success BBPS', 'BILL_PAYMENT', Receipt, 'pink'),
                        service('Total Success UPI Cash Withdrawal', 'UPI_CASH_WITHDRAWAL', QrCode, 'cyan'),
                        plain('Total Earnings', Number(stats?.TotalCommission) || 0, 'Credited to wallet, after TDS', IndianRupee, 'lilac'),
                        plain('Total Commission', Number(stats?.TotalGrossCommission) || 0, 'Gross, before TDS', IndianRupee, 'blue'),
                    ],
                ];
                return rows.map((row, r) => (
                    <section key={r} className={`stage-list grid gap-4 sm:grid-cols-2 ${row.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
                        {row.map((card) => {
                            const a = ACCENTS[card.accent];
                            const Icon = card.icon;
                            return (
                                // animate-ui Tilt: the card leans toward the pointer.
                                <Tilt key={card.title} maxTilt={6} perspective={900}>
                                {/* animate-ui Shine: a light sweeps across the card on hover. */}
                                <Shine asChild enableOnHover enable={!reduceMotion} color="#ffffff" opacity={0.55} duration={900}>
                                <TiltContent className={`group relative h-full overflow-hidden rounded-2xl border border-white/70 p-5 shadow-sm dark:border-white/10 ${a.card}`}>
                                    <div className="relative flex items-center justify-between gap-3">
                                        <span className="text-sm font-semibold">{card.title}</span>
                                        <div className="rounded-xl border border-white/90 bg-white/65 p-2.5 transition-transform duration-300 ease-out group-hover:-rotate-6 group-hover:scale-110 dark:border-white/10 dark:bg-white/10">
                                            <Icon className="h-5 w-5" />
                                        </div>
                                    </div>
                                    {loading && !stats ? <Skeleton className="relative mt-3 h-8 w-36" /> : (
                                        <p className="relative mt-3 text-2xl font-bold tracking-tight tabular-nums"><Counter value={card.amount} locale="en-IN" prefix="₹" decimals={2} fontSize="1em" /></p>
                                    )}
                                    {'share' in card ? (
                                        <div className="relative mt-4">
                                            <Progress value={loading && !stats ? 0 : card.share} className="h-1.5 bg-black/10 dark:bg-white/15" />
                                            <p className="mt-1.5 text-xs opacity-70">{loading && !stats ? '\u00a0' : `${card.share}% of total volume`}</p>
                                        </div>
                                    ) : (
                                        <p className="relative mt-4 text-xs opacity-70">{card.hint}</p>
                                    )}
                                </TiltContent>
                                </Shine>
                                </Tilt>
                            );
                        })}
                    </section>
                ));
            })()}

            <div className="grid gap-6 lg:grid-cols-5">
                {/* Quick actions */}
                <PortalSpotlight className="lg:col-span-2 rounded-2xl p-5">
                    <h3 className="text-lg font-semibold mb-4">Quick actions</h3>
                    <div className="stage-list grid grid-cols-2 gap-3">
                        {QUICK_ACTIONS.filter((a) => isServiceEnabled(user, a.service) && (!('provider' in a) || usesAepsProvider(user, 'fingpay') || usesAepsProvider(user, 'icchhamati'))).map(({ title, hint, url, icon: Icon, accent }) => (
                            <GlareHover key={url} width="100%" height="100%" borderRadius="0.75rem" glareColor="#B9A8F0" glareOpacity={0.45} blendMode="normal" rimGlint={false} style={{ display: 'grid', placeItems: 'stretch', borderWidth: 0 }}>
                            <button
                                onClick={() => navigate(url)}
                                className="group relative flex flex-col items-start gap-3 rounded-xl border bg-muted/40 p-4 text-left hover:border-foreground/20 active:scale-[0.98]"
                            >
                                <ArrowUpRight className="absolute right-3 top-3 h-4 w-4 text-muted-foreground opacity-0 transition-all group-hover:opacity-100 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                                {/* animate-ui Magnetic: the icon leans toward the pointer as it nears. */}
                                <Magnetic strength={reduceMotion ? 0 : 0.35} range={90}>
                                <div className={`rounded-full p-2.5 transition-transform duration-300 ease-out group-hover:scale-110 ${ACCENTS[accent].tile}`}>
                                    <Icon className="h-5 w-5" />
                                </div>
                                </Magnetic>
                                <div>
                                    <p className="font-semibold text-sm">{title}</p>
                                    <p className="text-xs text-muted-foreground">{hint}</p>
                                </div>
                            </button>
                            </GlareHover>
                        ))}
                    </div>
                </PortalSpotlight>

                {/* Recent activity */}
                <PortalSpotlight className="lg:col-span-3 rounded-2xl p-5">
                    <h3 className="text-lg font-semibold mb-4">Recent activity</h3>
                    {loading ? (
                        <div className="space-y-3">
                            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
                        </div>
                    ) : recentSales.length > 0 ? (
                        <ul className="divide-y divide-border">
                            <AnimatePresence initial={!listShown.current}>
                            {recentSales.map((sale, i) => {
                                const Icon = SALE_ICON[sale.service] || Receipt;
                                const tile = ACCENTS[SALE_ACCENT[sale.service] || 'pink'].tile;
                                return (
                                    <motion.li
                                        key={`${sale.date}-${sale.service}-${sale.amount}-${sale.details || sale.email || ''}`}
                                        initial={{ height: 0, opacity: 0 }}
                                        animate={{ height: 'auto', opacity: 1 }}
                                        exit={{ height: 0, opacity: 0 }}
                                        transition={{ duration: 0.45, ease: ARRIVE, delay: listShown.current ? 0 : i * 0.05 }}
                                        onAnimationComplete={() => { listShown.current = true; }}
                                        className="overflow-hidden"
                                    >
                                    <div className="flex items-center gap-3 py-3">
                                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${tile}`}>
                                            <Icon className="h-5 w-5" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="truncate text-sm font-semibold">{sale.service || sale.name}</p>
                                            <p className="truncate text-xs text-muted-foreground">{sale.name} · {sale.details || sale.email}</p>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-sm font-semibold tabular-nums">{sale.amount}</p>
                                            <div className="mt-1 flex items-center justify-end gap-2">
                                                {sale.date && (
                                                    <span className="text-[11px] text-muted-foreground">
                                                        {new Date(sale.date).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
                                                    </span>
                                                )}
                                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ${STATUS_PILL[sale.status] || PENDING_PILL}`}>
                                                    {sale.status}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                    </motion.li>
                                );
                            })}
                            </AnimatePresence>
                        </ul>
                    ) : (
                        <div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground">
                            <Inbox className="h-8 w-8 mb-2 opacity-60" />
                            <p className="text-sm">No activity in this period</p>
                        </div>
                    )}
                </PortalSpotlight>
            </div>

            {/* Bank 3 Aeps / Biometric KYC Modal */}
            {showMerchantKycModal && (
                <MerchantKycModal onClose={() => setShowMerchantKycModal(false)} />
            )}
        </div>
    );
};

export default Dashboard;
