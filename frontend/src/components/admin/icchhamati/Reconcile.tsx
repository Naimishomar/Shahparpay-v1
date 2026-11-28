import { useState } from 'react';
import { CheckCircle2, Loader2, ScanSearch } from 'lucide-react';
import { BUTTON, FIELD, TABLE, TD, TH, THEAD, TR, inr, serviceLabel, useApiGet } from '../../distributor/shared';
import { Panel, StatStrip, StatusDot } from '../../distributor/ui';
import { timeOf, todayIst, type OurTxn, type ViewProps } from './shared';

type Entry = { id: number; wallet: string; date: string; details: string; label: string; ref: string; type: 'CR' | 'DR'; amount: number };
type Kind = 'stuck_ours' | 'failed_ours' | 'amount' | 'missing_ours' | 'missing_theirs';
type Issue = { kind: Kind; entry?: Entry; ours?: OurTxn };
type ServiceEarning = {
    service: string; iccCount: number; iccAmount: number; iccCommission: number; iccCharges: number; iccEarned: number;
    portalCount: number; portalAmount: number; retailerCommission: number; chargesCollected: number; kept: number;
};
type Earnings = { services: ServiceEarning[]; tds: number; kept: number; totals: Omit<ServiceEarning, 'service' | 'kept'> };
type Result = {
    day: string; entries: number; principal: number; ours: number; matched: number; issues: Issue[];
    wallets: { id: number; name: string; entries: number; credits: number; debits: number; opening: number | null; closing: number | null }[];
    earnings: Earnings;
};

const money = (n: number) => (n < 0 ? `−${inr.format(-n)}` : inr.format(n));
const tone = (n: number) => (n < 0 ? 'text-[var(--lp-danger)]' : n > 0 ? 'text-[var(--lp-positive)]' : 'text-muted-foreground');

const RETAILER = 'bg-sky-500';
const ADMIN = 'bg-emerald-500';

/** How one pot of money split between retailers and the admin; a loss shows as the admin's red end. */
const SplitBar = ({ retailer, admin, tall }: { retailer: number; admin: number; tall?: boolean }) => {
    const pot = Math.max(retailer + Math.max(admin, 0), 0.01);
    return (
        <div className={`flex w-full overflow-hidden rounded-full bg-muted ${tall ? 'h-3' : 'h-1.5'}`}>
            <div className={`${RETAILER} transition-[width] duration-700`} style={{ width: `${(retailer / pot) * 100}%` }} />
            {admin > 0 && <div className={`${ADMIN} transition-[width] duration-700`} style={{ width: `${(admin / pot) * 100}%` }} />}
            {admin < 0 && <div className="w-1.5 flex-none bg-[var(--lp-danger)]" />}
        </div>
    );
};

const Who = ({ dot, label, value, share }: { dot: string; label: string; value: number; share?: number }) => (
    <div className="flex items-center gap-2 text-sm">
        <span aria-hidden className={`size-2.5 rounded-full ${dot}`} />
        <span className="text-muted-foreground">{label}</span>
        <span className={`lp-figure ml-auto ${value < 0 ? 'text-[var(--lp-danger)]' : 'text-foreground'}`}>{money(value)}</span>
        {share !== undefined && <span className="lp-figure w-10 text-right text-[12px] text-muted-foreground">{share}%</span>}
    </div>
);

const Step = ({ label, value, total, muted }: { label: string; value: number; total?: boolean; muted?: boolean }) => (
    <div className={`flex justify-between gap-4 py-1.5 text-sm ${total ? 'border-t pt-2.5 font-medium text-foreground' : muted ? 'text-muted-foreground' : 'text-foreground'}`}>
        <span>{label}</span>
        <span className={`lp-figure ${total ? '' : value < 0 ? 'text-[var(--lp-danger)]' : ''}`}>{total ? money(value) : `${value < 0 ? '−' : '+'}${inr.format(Math.abs(value))}`}</span>
    </div>
);

/** Who earned what on the day: the money Icchhamati paid, split between retailers and the admin. */
const DayProfit = ({ e }: { e: Earnings }) => {
    const t = e.totals;
    const earned = t.iccEarned + t.chargesCollected - e.tds;
    const pot = t.retailerCommission + Math.max(e.kept, 0);
    const pct = (n: number) => (pot > 0 ? Math.round((Math.max(n, 0) / pot) * 100) : 0);
    const services = e.services.filter((r) => r.iccEarned || r.chargesCollected || r.retailerCommission);

    return (
        <Panel title="Who earned what" description="The money Icchhamati paid us for the day, and how it split between retailers and the admin. Distributor commission is paused." flush>
            <div className="grid gap-px bg-border lg:grid-cols-2">
                <div className="bg-card p-5">
                    <p className="text-[13px] text-muted-foreground">Admin kept</p>
                    <p className={`lp-figure mt-2 text-[36px] leading-none tracking-[-0.02em] ${e.kept < 0 ? 'text-[var(--lp-danger)]' : 'text-[var(--lp-positive)]'}`}>{money(e.kept)}</p>
                    <p className="mt-2 text-[13px] text-muted-foreground">
                        {e.kept < 0 ? 'Retailers were paid more than we earned: the admin made a loss.' : <>out of <span className="lp-figure text-foreground">{money(earned)}</span> earned on <span className="lp-figure text-foreground">{t.iccCount}</span> transactions worth <span className="lp-figure text-foreground">{inr.format(t.iccAmount)}</span></>}
                    </p>
                    <div className="mt-5"><SplitBar retailer={t.retailerCommission} admin={e.kept} tall /></div>
                    <div className="mt-4 space-y-2">
                        <Who dot={RETAILER} label="Retailers got" value={t.retailerCommission} share={pct(t.retailerCommission)} />
                        <Who dot={ADMIN} label="Admin kept" value={e.kept} share={pct(e.kept)} />
                    </div>
                </div>
                <div className="bg-card p-5">
                    <p className="mb-2 text-[13px] text-muted-foreground">How it adds up</p>
                    <Step label="Commission from Icchhamati" value={t.iccCommission} />
                    {t.iccCharges !== 0 && <Step label="Charges Icchhamati took" value={-t.iccCharges} />}
                    {e.tds !== 0 && <Step label="TDS Icchhamati withheld" value={-e.tds} />}
                    {t.chargesCollected !== 0 && <Step label="Charges we took from retailers (no GST)" value={t.chargesCollected} />}
                    <Step label="Total earned" value={earned} total />
                    <Step label="Commission paid to retailers" value={-t.retailerCommission} />
                    <Step label="Admin kept" value={e.kept} total />
                </div>
            </div>

            {services.length > 0 && (
                <div className="border-t">
                    <p className="px-5 pt-4 text-[13px] text-muted-foreground">By service</p>
                    <div className="divide-y">
                        {services.map((r) => {
                            const gap = r.iccCount && r.portalCount && Math.abs(r.iccAmount - r.portalAmount) >= 1;
                            return (
                                <div key={r.service} className="grid gap-2 px-5 py-3.5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.2fr)] md:items-center md:gap-6">
                                    <div className="min-w-0">
                                        <p className="text-sm text-foreground">{r.service}</p>
                                        <p className="lp-figure text-[12px] text-muted-foreground">
                                            {r.iccCount || r.portalCount ? `${Math.max(r.iccCount, r.portalCount)} txns` : 'No transactions'}{r.iccAmount || r.portalAmount ? ` · ${inr.format(Math.max(r.iccAmount, r.portalAmount))}` : ''}
                                        </p>
                                        {gap ? <p className="lp-figure text-[12px] text-amber-700 dark:text-amber-400">Icchhamati {inr.format(r.iccAmount)} vs portal {inr.format(r.portalAmount)}</p> : null}
                                    </div>
                                    <SplitBar retailer={r.retailerCommission} admin={r.kept} />
                                    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px] md:justify-end">
                                        <span className="text-muted-foreground">Retailers <span className="lp-figure text-foreground">{money(r.retailerCommission)}</span></span>
                                        <span className="text-muted-foreground">Admin <span className={`lp-figure font-medium ${r.kept < 0 ? 'text-[var(--lp-danger)]' : 'text-[var(--lp-positive)]'}`}>{money(r.kept)}</span></span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </Panel>
    );
};

/** Each kind of difference, said as what happened and what to do about it. Most urgent first. */
const KINDS: { kind: Kind; title: string; hint: string; tone: string }[] = [
    { kind: 'stuck_ours', title: 'Done at Icchhamati, still pending with us', hint: 'Icchhamati has booked these. The retailer is waiting: check and settle them.', tone: 'bg-amber-500' },
    { kind: 'failed_ours', title: 'Failed or refunded with us, but booked at Icchhamati', hint: 'Icchhamati moved the money and never reversed it. A refund here may have been paid twice.', tone: 'bg-[var(--lp-danger)]' },
    { kind: 'amount', title: 'Amounts do not match', hint: 'The same transaction with a different amount on each side.', tone: 'bg-[var(--lp-danger)]' },
    { kind: 'missing_theirs', title: 'Successful with us, not on Icchhamati’s statement', hint: 'We credited or debited for these, but Icchhamati shows no entry for the day.', tone: 'bg-[var(--lp-danger)]' },
    { kind: 'missing_ours', title: 'On Icchhamati’s statement, not in Shahparpay', hint: 'Usually someone using the Icchhamati portal directly. Make sure each one is known.', tone: 'bg-muted-foreground' },
];

const IssueRow = ({ issue: { entry, ours }, onOpenTransactions }: { issue: Issue; onOpenTransactions: ViewProps['onOpenTransactions'] }) => {
    const body = (
        <>
            <span className="min-w-0 flex-1">
                <span className="block text-sm text-foreground">
                    {entry ? entry.label : ours ? serviceLabel(ours.type) : '—'}
                    {ours?.retailer && <span className="text-muted-foreground"> · {ours.retailer.name}</span>}
                </span>
                <span className="lp-figure mt-0.5 block truncate text-[12px] text-muted-foreground">
                    {entry ? `${timeOf(entry.date)} · ${entry.ref} · ${entry.wallet}` : ours ? `${new Date(ours.createdAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} · ${ours.transactionId}` : ''}
                </span>
            </span>
            <span className="grid shrink-0 grid-cols-2 gap-6 text-right">
                <span>
                    <span className="block text-[11px] text-muted-foreground">Icchhamati</span>
                    <span className="lp-figure text-sm text-foreground">{entry ? inr.format(entry.amount) : '—'}</span>
                </span>
                <span>
                    <span className="block text-[11px] text-muted-foreground">Shahparpay</span>
                    {ours ? <span className="inline-flex flex-col items-end"><span className="lp-figure text-sm text-foreground">{inr.format(ours.amount)}</span><StatusDot status={ours.status} /></span> : <span className="text-sm text-muted-foreground">—</span>}
                </span>
            </span>
        </>
    );
    return ours
        ? <button type="button" onClick={() => onOpenTransactions({ q: ours.transactionId })} className="flex w-full items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-muted/50">{body}</button>
        : <div className="flex items-center gap-4 px-5 py-3">{body}</div>;
};

/** One day of Icchhamati's statement lined up against our transactions. */
const Reconcile = ({ token, onOpenTransactions }: ViewProps) => {
    const [day, setDay] = useState(todayIst());
    const [run, setRun] = useState<string | null>(null);
    const result = useApiGet<Result>(token, run ? `/api/admin/icchhamati/reconcile?date=${run}` : null);
    const data = result.data?.day === run ? result.data : null;
    const busy = Boolean(run) && result.loading;

    return (
        <div className="flex flex-col gap-6">
            <Panel title="Reconcile with Icchhamati" description="Lines up one day of Icchhamati’s statement against Shahparpay’s transactions and lists only what differs.">
                <form onSubmit={(e) => { e.preventDefault(); if (run === day) result.reload(); else setRun(day); }} className="flex flex-wrap items-center gap-2">
                    <input type="date" value={day} max={todayIst()} onChange={(e) => setDay(e.target.value)} className={`${FIELD} sm:w-44 dark:[color-scheme:dark]`} aria-label="Day" />
                    <button disabled={busy || !day} className={BUTTON}>{busy ? <Loader2 size={16} className="animate-spin" /> : <ScanSearch size={16} strokeWidth={1.75} />} {busy ? 'Checking…' : 'Run check'}</button>
                    {busy && <span className="text-[13px] text-muted-foreground">Reading every statement page of the day. This can take a minute.</span>}
                </form>
                {result.error && <p className="mt-3 text-sm text-[var(--lp-danger)]">{result.error}</p>}
            </Panel>

            {data && (
                <>
                    <StatStrip items={[
                        { label: 'Icchhamati transactions', value: String(data.principal) },
                        { label: 'Our Icchhamati transactions', value: String(data.ours), hint: 'Successful, same day' },
                        { label: 'Matched', value: String(data.matched) },
                        { label: 'Need attention', value: String(data.issues.length), hint: data.issues.length ? 'Listed below' : 'All clear' },
                    ]} />

                    <DayProfit e={data.earnings} />

                    {data.issues.length === 0 ? (
                        <Panel>
                            <p className="flex items-center justify-center gap-2 py-6 text-sm text-foreground"><CheckCircle2 size={18} className="text-[var(--lp-positive)]" /> Everything on {new Date(`${data.day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} matches.</p>
                        </Panel>
                    ) : KINDS.map(({ kind, title, hint, tone }) => {
                        const list = data.issues.filter((i) => i.kind === kind);
                        if (!list.length) return null;
                        return (
                            <Panel key={kind} title={<span className="inline-flex items-center gap-2"><span aria-hidden className={`size-2 rounded-full ${tone}`} />{title} <span className="lp-figure text-muted-foreground">{list.length}</span></span>} description={hint} flush>
                                <div className="divide-y">{list.map((i, n) => <IssueRow key={n} issue={i} onOpenTransactions={onOpenTransactions} />)}</div>
                            </Panel>
                        );
                    })}

                    <Panel title="Wallets on the day" description="Money in and out of each Icchhamati wallet, from its own statement. In minus Out is how far the balance moved." flush>
                        <div className="overflow-x-auto">
                            <table className={TABLE}>
                                <thead><tr className={THEAD}>{['Wallet', 'Opening', 'Money in', 'Money out', 'Net', 'Closing'].map((h) => <th key={h} className={`${TH} ${h === 'Wallet' ? '' : 'text-right'}`}>{h}</th>)}</tr></thead>
                                <tbody>
                                    {data.wallets.map((w) => (
                                        <tr key={w.id} className={TR}>
                                            <td className={TD}><p className="text-foreground">{w.name}</p><p className="text-[12px] text-muted-foreground">{w.entries} entries</p></td>
                                            <td className={`${TD} lp-figure text-right text-muted-foreground`}>{w.opening === null ? '—' : inr.format(w.opening)}</td>
                                            <td className={`${TD} lp-figure text-right text-[var(--lp-positive)]`}>+{inr.format(w.credits)}</td>
                                            <td className={`${TD} lp-figure text-right text-foreground`}>−{inr.format(w.debits)}</td>
                                            <td className={`${TD} lp-figure text-right ${tone(w.credits - w.debits)}`}>{w.credits - w.debits >= 0 ? '+' : ''}{money(w.credits - w.debits)}</td>
                                            <td className={`${TD} lp-figure text-right text-foreground`}>{w.closing === null ? '—' : inr.format(w.closing)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Panel>
                </>
            )}
        </div>
    );
};

export default Reconcile;
