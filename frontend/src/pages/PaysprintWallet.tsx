import { useCallback, useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { ArrowRight, Building2, FileUp, Landmark, Plus, RefreshCw, SearchCheck, Send, Trash2, Wallet } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { txnRef } from '@/lib/txnRef';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * A PaySprint retailer's AEPS and Main wallets: move AEPS to Main (Main pays
 * PAN, TaxSuite and PaySprint's charges; fund requests fill it too) and settle
 * AEPS to the bank over PaySprint payout. Backend: /api/aeps/paysprint-wallet;
 * balances from /api/wallet/balance like everyone's.
 */

const API = `${import.meta.env.VITE_BACKEND_URL}/api/aeps/paysprint-wallet`;
const INPUT = 'w-full rounded-xl border bg-background px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none transition focus:border-zinc-400 focus:ring-4 focus:ring-zinc-400/15';
const BUTTON = 'btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50';
const QUIET = 'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/5';
const CARD = 'rounded-3xl border bg-card p-5 shadow-sm md:p-6';
const inr = (n: number) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const errorOf = (e: any, fallback: string) => e?.response?.data?.message || fallback;

const STATUS_TONE: Record<string, string> = {
    SUCCESS: 'text-emerald-600', VERIFIED: 'text-emerald-600',
    FAILED: 'text-red-600', REJECTED: 'text-red-600',
};

const PaysprintWallet = () => {
    const { token } = useAuth();
    const headers = { headers: { Authorization: `Bearer ${token}` } };
    const [balance, setBalance] = useState({ aepsBalance: 0, mainBalance: 0 });
    const [historyKind, setHistoryKind] = useState<'settlement' | 'transfer'>('settlement');
    const [transfer, setTransfer] = useState({ amount: '', pin: '' });
    const [banks, setBanks] = useState<any[]>([]);
    const [config, setConfig] = useState<any>(null);
    const [history, setHistory] = useState<any[]>([]);
    const [busy, setBusy] = useState<string | null>(null);

    const [settle, setSettle] = useState({ bankId: '', amount: '', pin: '', mode: 'IMPS' });
    const [adding, setAdding] = useState(false);
    const [bankForm, setBankForm] = useState({ accountNumber: '', ifscCode: '', bankName: '', accountHolderName: '', accountType: 'PRIMARY' });
    const [docFor, setDocFor] = useState<string | null>(null);

    const loadBalance = useCallback(() => axios.get(`${import.meta.env.VITE_BACKEND_URL}/api/wallet/balance`, headers).then((r) => r.data.success && setBalance({ aepsBalance: r.data.data.aepsBalance, mainBalance: r.data.data.mainBalance })).catch(() => {}),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [token]);
    const loadBanks = useCallback(() => axios.get(`${API}/banks`, headers).then((r) => r.data.success && setBanks(r.data.data || [])).catch(() => {}),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [token]);
    const loadHistory = useCallback((kind: 'settlement' | 'transfer') =>
        axios.get(`${API}/history?kind=${kind}`, headers).then((r) => r.data.success && setHistory(r.data.data || [])).catch(() => {}),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [token]);

    useEffect(() => {
        loadBalance();
        loadBanks();
        axios.get(`${API}/settle/config`, headers).then((r) => r.data.success && setConfig(r.data.data)).catch(() => {});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token]);
    useEffect(() => { loadHistory(historyKind); }, [historyKind, loadHistory]);

    const refreshAll = () => {
        loadBalance();
        loadHistory(historyKind);
        window.dispatchEvent(new Event('wallet-updated'));
    };

    const run = async (key: string, fn: () => Promise<void>) => {
        setBusy(key);
        try { await fn(); } finally { setBusy(null); }
    };

    const doTransfer = (e: FormEvent) => {
        e.preventDefault();
        run('transfer', async () => {
            try {
                const r = await axios.post(`${API}/transfer`, { amount: Number(transfer.amount), pin: transfer.pin }, headers);
                toast.success(r.data.message);
                setTransfer({ amount: '', pin: '' });
            } catch (err: any) {
                const d = err?.response?.data;
                if (d?.pending) toast.warning(d.message); else toast.error(errorOf(err, 'Transfer failed'));
            }
            refreshAll();
        });
    };

    const doSettle = (e: FormEvent) => {
        e.preventDefault();
        run('settle', async () => {
            try {
                const r = await axios.post(`${API}/settle`, { ...settle, amount: Number(settle.amount) }, headers);
                toast.success(r.data.message);
                setSettle((s) => ({ ...s, amount: '', pin: '' }));
            } catch (err: any) {
                const d = err?.response?.data;
                if (d?.pending) toast.warning(d.message); else toast.error(errorOf(err, 'Settlement failed'));
            }
            refreshAll();
        });
    };

    const checkSettlement = (transactionId: string) => run(`st:${transactionId}`, async () => {
        try {
            const r = await axios.post(`${API}/settle/status`, { transactionId }, headers);
            toast.info(r.data.message);
        } catch (err) { toast.error(errorOf(err, 'Could not check the status')); }
        refreshAll();
    });

    const addBank = (e: FormEvent) => {
        e.preventDefault();
        run('add', async () => {
            try {
                const r = await axios.post(`${API}/banks`, bankForm, headers);
                toast.success(r.data.message);
                setAdding(false);
                setBankForm({ accountNumber: '', ifscCode: '', bankName: '', accountHolderName: '', accountType: 'PRIMARY' });
                if (r.data.needsDocument && r.data.data?._id) setDocFor(r.data.data._id);
                loadBanks();
            } catch (err) { toast.error(errorOf(err, 'Could not add the account')); }
        });
    };

    const syncBanks = () => run('sync', async () => {
        try { await axios.get(`${API}/banks/sync`, headers); loadBanks(); toast.success('Accounts refreshed from PaySprint'); }
        catch (err) { toast.error(errorOf(err, 'Could not refresh accounts')); }
    });
    const bankStatus = (id: string) => run(`bs:${id}`, async () => {
        try { const r = await axios.get(`${API}/banks/${id}/status`, headers); toast.info(r.data.message); loadBanks(); }
        catch (err) { toast.error(errorOf(err, 'Could not check the account')); }
    });
    const removeBank = (id: string) => run(`rm:${id}`, async () => {
        try { await axios.delete(`${API}/banks/${id}`, headers); loadBanks(); toast.success('Account removed'); }
        catch (err) { toast.error(errorOf(err, 'Could not remove the account')); }
    });
    const uploadDoc = (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        data.append('bankId', String(docFor));
        run('doc', async () => {
            try { const r = await axios.post(`${API}/banks/document`, data, headers); toast.success(r.data.message); setDocFor(null); loadBanks(); }
            catch (err) { toast.error(errorOf(err, 'Could not upload the document')); }
        });
    };

    const verified = banks.filter((b) => b.status === 'VERIFIED');
    const fee = config?.fee?.total ?? 0;

    return (
        <div className="flex w-full flex-col gap-6 animate-in fade-in duration-200">
            <section className={CARD}>
                <div className="flex items-center gap-3">
                    <div className="icon-chip rounded-2xl p-3"><Wallet className="h-6 w-6" /></div>
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight">AEPS Wallet Settlement</h1>
                        <p className="text-sm text-muted-foreground">Settle your AEPS Wallet to your bank through PaySprint, or move money to your Main Wallet.</p>
                    </div>
                </div>
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    <div className="tint-sky rounded-2xl p-4">
                        <p className="text-xs font-semibold uppercase tracking-wider opacity-70">AEPS Wallet</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums">{inr(balance.aepsBalance)}</p>
                        <p className="mt-1 text-xs opacity-70">AEPS and Micro ATM withdrawals land here; cash deposits are paid from it.</p>
                    </div>
                    <div className="tint-peach rounded-2xl p-4">
                        <p className="text-xs font-semibold uppercase tracking-wider opacity-70">Main Wallet</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums">{inr(balance.mainBalance)}</p>
                        <p className="mt-1 text-xs opacity-70">Pays PAN, TaxSuite and PaySprint charges (onboarding, daily 2FA login).</p>
                    </div>
                </div>
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
                <form onSubmit={doTransfer} className={CARD}>
                    <h2 className="flex items-center gap-2 text-lg font-semibold">AEPS Wallet <ArrowRight className="h-4 w-4" /> Main Wallet</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Done through PaySprint. A fund request also fills your Main Wallet.</p>
                    <div className="mt-4 grid gap-3">
                        <input className={INPUT} type="number" min="1" step="0.01" placeholder="Amount" value={transfer.amount} onChange={(e) => setTransfer({ ...transfer, amount: e.target.value })} required />
                        <input className={INPUT} type="password" inputMode="numeric" maxLength={4} placeholder="Wallet PIN" value={transfer.pin} onChange={(e) => setTransfer({ ...transfer, pin: e.target.value.replace(/\D/g, '') })} required />
                        <button className={BUTTON} disabled={busy !== null}>{busy === 'transfer' ? <RefreshCw className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />} Move to Main</button>
                    </div>
                </form>

                <form onSubmit={doSettle} className={CARD}>
                    <h2 className="flex items-center gap-2 text-lg font-semibold"><Landmark className="h-5 w-5" /> Settle to bank</h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                        From your AEPS Wallet through PaySprint payout{config ? ` · ${inr(config.limits.min)}–${inr(config.limits.max)} · charge ${inr(fee)} (GST included) · ${config.hours.start}–${config.hours.end} IST` : ''}.
                    </p>
                    <div className="mt-4 grid gap-3">
                        <select className={INPUT} value={settle.bankId} onChange={(e) => setSettle({ ...settle, bankId: e.target.value })} required>
                            <option value="">{verified.length ? 'Choose an active account' : 'Add and activate an account below'}</option>
                            {verified.map((b) => <option key={b._id} value={b._id}>{b.bankName} · {String(b.accountNumber).slice(-4).padStart(8, '•')}</option>)}
                        </select>
                        <div className="grid grid-cols-2 gap-3">
                            <input className={INPUT} type="number" min={config?.limits.min ?? 100} max={config?.limits.max ?? 100000} step="1" placeholder="Amount" value={settle.amount} onChange={(e) => setSettle({ ...settle, amount: e.target.value })} required />
                            <select className={INPUT} value={settle.mode} onChange={(e) => setSettle({ ...settle, mode: e.target.value })}>
                                <option value="IMPS">IMPS</option>
                                <option value="NEFT">NEFT</option>
                            </select>
                        </div>
                        <input className={INPUT} type="password" inputMode="numeric" maxLength={4} placeholder="Wallet PIN" value={settle.pin} onChange={(e) => setSettle({ ...settle, pin: e.target.value.replace(/\D/g, '') })} required />
                        {Number(settle.amount) > 0 && <p className="text-xs text-muted-foreground">{inr(Number(settle.amount) + fee)} will leave your AEPS Wallet.</p>}
                        <button className={BUTTON} disabled={busy !== null || config?.hours?.open === false}>{busy === 'settle' ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Settle</button>
                    </div>
                </form>
            </div>

            <section className={CARD}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-lg font-semibold"><Building2 className="h-5 w-5" /> PaySprint settlement accounts</h2>
                    <div className="flex gap-2">
                        <button type="button" onClick={syncBanks} disabled={busy !== null} className={QUIET}><RefreshCw className={`h-3.5 w-3.5 ${busy === 'sync' ? 'animate-spin' : ''}`} /> Refresh</button>
                        <button type="button" onClick={() => setAdding((v) => !v)} className={QUIET}><Plus className="h-3.5 w-3.5" /> Add account</button>
                    </div>
                </div>

                {adding && (
                    <form onSubmit={addBank} className="mt-4 grid gap-3 rounded-2xl border p-4 sm:grid-cols-2">
                        <input className={INPUT} placeholder="Account number" value={bankForm.accountNumber} onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value.replace(/\D/g, '') })} required />
                        <input className={INPUT} placeholder="IFSC" value={bankForm.ifscCode} onChange={(e) => setBankForm({ ...bankForm, ifscCode: e.target.value.toUpperCase() })} required />
                        <input className={INPUT} placeholder="Bank name" value={bankForm.bankName} onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })} required />
                        <input className={INPUT} placeholder="Account holder (blank = your KYC name)" value={bankForm.accountHolderName} onChange={(e) => setBankForm({ ...bankForm, accountHolderName: e.target.value })} />
                        <select className={INPUT} value={bankForm.accountType} onChange={(e) => setBankForm({ ...bankForm, accountType: e.target.value })}>
                            <option value="PRIMARY">Own account</option>
                            <option value="RELATIVE">Relative's account (needs a document)</option>
                        </select>
                        <button className={BUTTON} disabled={busy !== null}>{busy === 'add' ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add at PaySprint</button>
                    </form>
                )}

                {docFor && (
                    <form onSubmit={uploadDoc} className="mt-4 grid gap-3 rounded-2xl border p-4 sm:grid-cols-2">
                        <p className="text-sm font-medium sm:col-span-2">Supporting document for this account (PNG / JPG)</p>
                        <label className="text-xs text-muted-foreground">Passbook / statement *<input name="passbook" type="file" accept="image/png,image/jpeg" required className="mt-1 block w-full text-sm" /></label>
                        <label className="text-xs text-muted-foreground">PAN (optional)<input name="panimage" type="file" accept="image/png,image/jpeg" className="mt-1 block w-full text-sm" /></label>
                        <label className="text-xs text-muted-foreground">Aadhaar front (relative)<input name="front_aadhar" type="file" accept="image/png,image/jpeg" className="mt-1 block w-full text-sm" /></label>
                        <label className="text-xs text-muted-foreground">Aadhaar back (relative)<input name="back_aadhar" type="file" accept="image/png,image/jpeg" className="mt-1 block w-full text-sm" /></label>
                        <select name="doctype" className={INPUT} defaultValue="PAN"><option value="PAN">PAN</option><option value="AADHAAR">Aadhaar</option></select>
                        <div className="flex gap-2">
                            <button className={BUTTON} disabled={busy !== null}><FileUp className="h-4 w-4" /> Upload</button>
                            <button type="button" className={QUIET} onClick={() => setDocFor(null)}>Cancel</button>
                        </div>
                    </form>
                )}

                <ul className="mt-4 divide-y">
                    {banks.length === 0 && <li className="py-4 text-sm text-muted-foreground">No PaySprint settlement account yet.</li>}
                    {banks.map((b) => (
                        <li key={b._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                            <div className="min-w-0">
                                <p className="text-sm font-medium">{b.bankName} · {b.accountNumber}</p>
                                <p className="text-xs text-muted-foreground">{b.accountHolderName} · {b.ifscCode} · <span className={STATUS_TONE[b.status] || 'text-amber-600'}>{b.status === 'VERIFIED' ? 'Active' : b.status === 'REJECTED' ? 'Deactivated' : 'Not active yet'}</span></p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {b.status !== 'VERIFIED' && <button type="button" onClick={() => setDocFor(b._id)} className={QUIET}><FileUp className="h-3.5 w-3.5" /> Document</button>}
                                <button type="button" onClick={() => bankStatus(b._id)} disabled={busy !== null} className={QUIET}><SearchCheck className="h-3.5 w-3.5" /> Status</button>
                                <button type="button" onClick={() => removeBank(b._id)} disabled={busy !== null} className={QUIET}><Trash2 className="h-3.5 w-3.5" /> Remove</button>
                            </div>
                        </li>
                    ))}
                </ul>
            </section>

            <section className={CARD}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold">History</h2>
                    <div className="inline-flex rounded-xl border p-1">
                        {(['settlement', 'transfer'] as const).map((k) => (
                            <button key={k} type="button" onClick={() => setHistoryKind(k)} className={`rounded-lg px-3 py-1 text-xs font-semibold ${historyKind === k ? 'btn-primary' : 'text-muted-foreground'}`}>
                                {k === 'settlement' ? 'Settlements' : 'AEPS → Main'}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Reference</th><th className="py-2 pr-3">{historyKind === 'settlement' ? 'Account' : 'Note'}</th><th className="py-2 pr-3 text-right">Amount</th><th className="py-2 pr-3">Status</th><th /></tr></thead>
                        <tbody>
                            {history.length === 0 && <tr><td colSpan={6} className="py-4 text-muted-foreground">Nothing yet.</td></tr>}
                            {history.map((t) => {
                                const open = t.status === 'PENDING' || t.status === 'PROCESSING';
                                return (
                                    <tr key={t._id} className="border-t">
                                        <td className="py-2 pr-3 whitespace-nowrap">{new Date(t.createdAt).toLocaleString('en-IN')}</td>
                                        <td className="py-2 pr-3 font-mono text-xs">{txnRef(t)}</td>
                                        <td className="py-2 pr-3">{historyKind === 'settlement' ? `${t.metadata?.bankName || ''} ${t.metadata?.bankAccount || ''}` : t.metadata?.apiMessage || 'AEPS → Main'}</td>
                                        <td className="py-2 pr-3 text-right tabular-nums">{inr(t.amount)}</td>
                                        <td className={`py-2 pr-3 ${STATUS_TONE[t.status] || 'text-amber-600'}`}>{t.status}</td>
                                        <td className="py-2">{open && historyKind === 'settlement' && <button type="button" onClick={() => checkSettlement(t.transactionId)} disabled={busy !== null} className={QUIET}>Check</button>}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>
    );
};

export default PaysprintWallet;
