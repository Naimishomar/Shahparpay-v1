import { useState } from 'react';
import { CheckCircle2, Loader2, ScanSearch } from 'lucide-react';
import { BUTTON, FIELD, TABLE, TD, TH, THEAD, TR, inr, serviceLabel, useApiGet } from '../../distributor/shared';
import { Panel, StatStrip, StatusDot } from '../../distributor/ui';
import { timeOf, todayIst, type OurTxn, type ViewProps } from './shared';

type Entry = { id: number; wallet: string; date: string; details: string; label: string; ref: string; type: 'CR' | 'DR'; amount: number };
type Kind = 'stuck_ours' | 'failed_ours' | 'amount' | 'missing_ours' | 'missing_theirs';
type Issue = { kind: Kind; entry?: Entry; ours?: OurTxn };
type ServiceEarning = { service: string; count: number; commission: number; charges: number; retailer: number; distributor: number; collected: number; profit: number; adminCredited: number };
type Earnings = {
    services: ServiceEarning[]; tds: number; profit: number; adminCredited: number; gap: number;
    totals: { commission: number; charges: number; retailer: number; distributor: number; collected: number };
};
type Result = {
    day: string; entries: number; principal: number; ours: number; matched: number; issues: Issue[];
    wallets: { id: number; name: string; entries: number; credits: number; debits: number; opening: number | null; closing: number | null }[];
    earnings: Earnings;
};

const money = (n: number) => (n < 0 ? `−${inr.format(-n)}` : inr.format(n));
const tone = (n: number) => (n < 0 ? 'text-[var(--lp-danger)]' : n > 0 ? 'text-[var(--lp-positive)]' : 'text-muted-foreground');

/** The day's real profit from Icchhamati, set beside what the admin wallet was credited. */
const DayProfit = ({ e }: { e: Earnings }) => {
    const cols: [keyof ServiceEarning, string][] = [
        ['commission', 'Icchhamati commission'], ['charges', 'Icchhamati charges'], ['retailer', 'Paid to retailers'],
        ['distributor', 'Paid to distributors'], ['collected', 'Charges we collected'], ['profit', 'Profit'], ['adminCredited', 'Admin wallet got'],
    ];
    const over = e.gap > 0.009;
    const under = e.gap < -0.009;
    return (
        <Panel title="Day’s profit" description="What Icchhamati paid us, less what we paid retailers and distributors, plus the charges we collected (GST excluded). Set beside what the admin wallet was credited." flush>
            <div className="grid gap-px border-b bg-border sm:grid-cols-3">
                <div className="bg-card p-5">
                    <p className="text-[13px] text-muted-foreground">Real profit</p>
                    <p className={`lp-figure mt-2 text-[26px] leading-none tracking-[-0.02em] ${e.profit < 0 ? 'text-[var(--lp-danger)]' : 'text-foreground'}`}>{money(e.profit)}</p>
                    <p className="mt-2 text-[12px] text-muted-foreground">From Icchhamati’s statement, after {inr.format(e.tds)} TDS</p>
                </div>
                <div className="bg-card p-5">
                    <p className="text-[13px] text-muted-foreground">Credited to admin wallet</p>
                    <p className="lp-figure mt-2 text-[26px] leading-none tracking-[-0.02em] text-foreground">{money(e.adminCredited)}</p>
                    <p className="mt-2 text-[12px] text-muted-foreground">Worked out from the expected provider rate</p>
                </div>
                <div className={`p-5 ${over ? 'bg-[var(--lp-danger-soft)]' : 'bg-card'}`}>
                    <p className="text-[13px] text-muted-foreground">Admin wallet adjustment</p>
                    <p className={`lp-figure mt-2 text-[26px] leading-none tracking-[-0.02em] ${over ? 'text-[var(--lp-danger)]' : under ? 'text-[var(--lp-positive)]' : 'text-foreground'}`}>
                        {over ? `−${inr.format(e.gap)}` : under ? `+${inr.format(-e.gap)}` : inr.format(0)}
                    </p>
                    <p className="mt-2 text-[12px] text-muted-foreground">
                        {over ? 'Credited more than was earned: reduce the admin wallet by this.' : under ? 'Earned more than was credited: add this to the admin wallet.' : 'The admin wallet matches the real profit.'}
                    </p>
                </div>
            </div>
            <div className="overflow-x-auto">
                <table className={TABLE}>
                    <thead>
                        <tr className={THEAD}>
                            <th className={TH}>Service</th>
                            {cols.map(([, h]) => <th key={h} className={`${TH} text-right`}>{h}</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {e.services.map((r) => (
                            <tr key={r.service} className={TR}>
                                <td className={TD}><p className="text-foreground">{r.service}</p>{r.count > 0 && <p className="lp-figure text-[12px] text-muted-foreground">{r.count} with us</p>}</td>
                                {cols.map(([k]) => (
                                    <td key={k} className={`${TD} lp-figure text-right ${k === 'profit' ? tone(r.profit) : 'text-foreground'}`}>{Number(r[k]) ? money(Number(r[k])) : <span className="text-muted-foreground">—</span>}</td>
                                ))}
                            </tr>
                        ))}
                        <tr className={TR}>
                            <td className={`${TD} text-muted-foreground`}>TDS withheld by Icchhamati</td>
                            <td colSpan={5} />
                            <td className={`${TD} lp-figure text-right ${tone(-e.tds)}`}>{e.tds ? money(-e.tds) : '—'}</td>
                            <td />
                        </tr>
                    </tbody>
                    <tfoot>
                        <tr className="border-t font-medium">
                            <td className={`${TD} text-foreground`}>Total</td>
                            {(['commission', 'charges', 'retailer', 'distributor', 'collected'] as const).map((k) => <td key={k} className={`${TD} lp-figure text-right text-foreground`}>{money(e.totals[k])}</td>)}
                            <td className={`${TD} lp-figure text-right ${tone(e.profit)}`}>{money(e.profit)}</td>
                            <td className={`${TD} lp-figure text-right text-foreground`}>{money(e.adminCredited)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>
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
