import { useState } from 'react';
import { Loader2, ScanSearch } from 'lucide-react';
import { BUTTON, FIELD, inr, serviceLabel, useApiGet } from '../../distributor/shared';
import { Empty, Panel } from '../../distributor/ui';
import { ROLE_LABEL, signed, timeOf, todayIst, type LedgerRow, type OurTxn, type ViewProps } from './shared';

type Balance = { main: number; aeps: number; delta: { main: number; aeps: number }; commission: number; tds: number; refund?: { main: number; aeps: number } };
type Line = Pick<LedgerRow, 'id' | 'date' | 'details' | 'label' | 'role' | 'ref' | 'type' | 'amount' | 'balance'> & { wallet: string };
type Row = {
    /** Statement lines of one transaction, principal first. */
    entries: Line[];
    ours: (OurTxn & { wallet: Balance | null }) | null;
};

const change = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${inr.format(Math.abs(n))}`;
const ourTime = (t: OurTxn) => new Date(t.createdAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/** The transaction's line, its commission and charges under it, and the balance after the last of them. */
const Theirs = ({ lines }: { lines: Line[] }) => {
    const [e, ...rest] = lines;
    const last = lines.reduce((a, b) => (b.id > a.id ? b : a));
    return (
        <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-foreground">
                    {e.label}
                    {e.role !== 'principal' && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-normal text-muted-foreground">{ROLE_LABEL[e.role]}</span>}
                </p>
                <p className="mt-0.5 truncate text-[13px] text-muted-foreground"><span className="lp-figure">{timeOf(e.date)}</span>{e.ref && <> · <span className="lp-figure">{e.ref}</span></>} · {e.wallet}</p>
            </div>
            <div className="shrink-0 text-right">
                <p className={`lp-figure text-[15px] ${e.type === 'CR' ? 'text-[var(--lp-positive)]' : 'text-foreground'}`}>{signed(e.type, e.amount)}</p>
                {rest.map((x) => (
                    <p key={x.id} className="lp-figure mt-0.5 text-xs text-muted-foreground">{signed(x.type, x.amount)} {ROLE_LABEL[x.role].toLowerCase()}</p>
                ))}
                <p className="lp-figure mt-0.5 text-xs text-muted-foreground">Bal {inr.format(last.balance)}</p>
            </div>
        </div>
    );
};

const Ours = ({ t, onOpen }: { t: NonNullable<Row['ours']>; onOpen: () => void }) => {
    const w = t.wallet;
    // The wallet the transaction moved; Trade when it touched AEPS, else Utility.
    const trade = w ? w.delta.aeps !== 0 : false;
    const moved = w ? (trade ? w.delta.aeps : w.delta.main) : 0;
    // The wallet took the transaction and its commission net of TDS as one move; shown apart, like Icchhamati's lines.
    const principal = w ? Math.round((moved - w.commission + w.tds) * 100) / 100 : 0;
    return (
        <button type="button" onClick={onOpen} className="flex w-full min-w-0 items-start justify-between gap-3 text-left">
            <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium text-foreground">
                    {serviceLabel(t.type)}
                    {t.status !== 'SUCCESS' && <span className="rounded-md bg-[var(--lp-danger-soft)] px-1.5 py-0.5 text-[11px] font-normal text-[var(--lp-danger)]">{t.status.charAt(0) + t.status.slice(1).toLowerCase()}</span>}
                </p>
                <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                    <span className="lp-figure">{ourTime(t)}</span> · {t.retailer?.name ?? '—'}{t.retailer?.retailerId && ` (${t.retailer.retailerId})`} · <span className="lp-figure">{t.transactionId}</span>
                </p>
            </div>
            <div className="shrink-0 text-right">
                <p className={`lp-figure text-[15px] ${principal > 0 ? 'text-[var(--lp-positive)]' : 'text-foreground'}`}>{w ? change(principal) : inr.format(t.amount)}</p>
                {w && w.commission > 0 && <p className="lp-figure mt-0.5 text-xs text-muted-foreground">{change(w.commission)} commission</p>}
                {w && w.tds > 0 && <p className="lp-figure mt-0.5 text-xs text-muted-foreground">{change(-w.tds)} TDS</p>}
                {w?.refund && <p className="lp-figure mt-0.5 text-xs text-muted-foreground">{change(trade ? w.refund.aeps : w.refund.main)} refund</p>}
                <p className="lp-figure mt-0.5 text-xs text-muted-foreground">{w ? `${trade ? 'Trade' : 'Utility'} bal ${inr.format(trade ? w.aeps : w.main)}` : 'Balance unknown'}</p>
            </div>
        </button>
    );
};

const Missing = ({ children }: { children: React.ReactNode }) => <p className="text-[13px] text-amber-700 dark:text-amber-400">{children}</p>;

/** One day: each Icchhamati statement line beside our transaction, with the balance each side was left at. */
const SideBySide = ({ token, onOpenTransactions }: ViewProps) => {
    const [day, setDay] = useState(todayIst());
    const [run, setRun] = useState<string | null>(todayIst());
    const result = useApiGet<{ day: string; rows: Row[] }>(token, run ? `/api/admin/icchhamati/side-by-side?date=${run}` : null);
    const data = result.data?.day === run ? result.data : null;
    const busy = Boolean(run) && result.loading;

    return (
        <Panel
            title="Icchhamati and Shahparpay, side by side"
            description="Every line of Icchhamati's statement next to the Shahparpay transaction it belongs to. Left: Icchhamati's amount and wallet balance. Right: what moved in the retailer's wallet and its balance after."
            flush
        >
            <form onSubmit={(e) => { e.preventDefault(); if (run === day) result.reload(); else setRun(day); }} className="flex flex-wrap items-center gap-2 border-b px-5 py-3">
                <input type="date" value={day} max={todayIst()} onChange={(e) => setDay(e.target.value)} className={`${FIELD} sm:w-44 dark:[color-scheme:dark]`} aria-label="Day" />
                <button disabled={busy || !day} className={BUTTON}>{busy ? <Loader2 size={16} className="animate-spin" /> : <ScanSearch size={16} strokeWidth={1.75} />} {busy ? 'Loading…' : 'Show'}</button>
                {busy && <span className="text-[13px] text-muted-foreground">Reading every statement page of the day. This can take a minute.</span>}
            </form>

            {result.error && <p className="px-5 pt-4 text-sm text-[var(--lp-danger)]">{result.error}</p>}
            {data && !data.rows.length && <Empty>Nothing on either side this day.</Empty>}
            {data && data.rows.length > 0 && (
                <>
                    <div className="hidden grid-cols-2 gap-6 border-b bg-muted/60 px-5 py-1.5 text-[12px] font-medium text-muted-foreground md:grid">
                        <span>Icchhamati</span><span>Shahparpay</span>
                    </div>
                    <div className="divide-y">
                        {data.rows.map((r, i) => (
                            <div key={r.entries[0] ? `e${r.entries[0].id}` : `o${r.ours?.id ?? i}`} className="grid gap-2 px-5 py-3.5 md:grid-cols-2 md:gap-6">
                                {r.entries.length ? <Theirs lines={r.entries} /> : <Missing>Not on Icchhamati's statement</Missing>}
                                {r.ours
                                    ? <Ours t={r.ours} onOpen={() => onOpenTransactions({ q: r.ours!.transactionId })} />
                                    : r.entries[0]?.ref ? <Missing>No Shahparpay transaction found</Missing> : <p className="text-[13px] text-muted-foreground">Internal entry of the account</p>}
                            </div>
                        ))}
                    </div>
                </>
            )}
        </Panel>
    );
};

export default SideBySide;
