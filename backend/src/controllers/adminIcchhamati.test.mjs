// Run: node src/controllers/adminIcchhamati.test.mjs
import assert from 'node:assert';
import { toWallet, toLedgerRow, getWallets, getWalletLedger, getProviderUpiCwHistory, reconcileDay, pairDay, getSideBySide, getStatusCheck, setLowBalanceAlert } from './adminIcchhamati.controller.js';
import { parseLedgerDetails, pickMatch, dayEarnings } from '../utils/icchhamatiLedger.js';
import { lowBalanceChanges } from '../workers/icchhamatiBalance.worker.js';

// Shape as the live /api/accounts answers.
const wallet = toWallet({
  id: 2670, name: 'Utility Wallet', number: '****0985', balance: '₹295', available_balance: '₹295',
  hold_amount: '₹0.00', status: 1, is_primary: false, full_number: '8240039776260985', upi: '8240039776-1@bp',
  raw_balance: '295.25', raw_available_balance: 295.25, raw_hold_amount: '0.00',
});
assert.deepEqual(wallet, {
  id: 2670, name: 'Utility Wallet', number: '****0985', isPrimary: false,
  balance: 295.25, available: 295.25, hold: 0, active: true,
});
assert.ok(!('full_number' in wallet) && !('upi' in wallet), 'full account number and UPI never leave the server');

// The company's float is for admins only.
let code;
await getWallets({ user: { role: 'retailer' } }, { status: (c) => ((code = c), { json: () => {} }) });
assert.equal(code, 403);

let cwCode;
await getProviderUpiCwHistory({ user: { role: 'retailer' } }, { status: (c) => ((cwCode = c), { json: () => {} }) });
assert.equal(cwCode, 403);

// Shape as the live /api/accounts/:id statement answers.
assert.deepEqual(
  toLedgerRow({ id: 373499, details: 'Pan Verification', type: 'DR', pre_balance: '258.28', amount: '-₹4.00', balance: '₹16,254.28', date: '2026-11-28 10:03:19' }),
  { id: 373499, details: 'Pan Verification', type: 'DR', amount: 4, preBalance: 258.28, balance: 16254.28, date: '2026-11-28 10:03:19', label: 'Pan Verification', role: 'internal', ref: null },
);

let ledgerCode;
await getWalletLedger({ user: { role: 'distributor' }, params: { id: '2670' }, query: {} }, { status: (c) => ((ledgerCode = c), { json: () => {} }) });
assert.equal(ledgerCode, 403);
await getWalletLedger({ user: { role: 'admin' }, params: { id: '../payouts' }, query: {} }, { status: (c) => ((ledgerCode = c), { json: () => {} }) });
assert.equal(ledgerCode, 400, 'wallet id never reaches the provider path unless numeric');

// --------------------------------------------- statement lines, as seen live
const parsed = (d) => parseLedgerDetails(d);
assert.deepEqual(parsed('CW - Transaction 568948004766'), { label: 'AEPS cash withdrawal', role: 'principal', ref: '568948004766' });
assert.deepEqual(parsed('CW - Commission 568948004766'), { label: 'AEPS cash withdrawal', role: 'commission', ref: '568948004766' });
assert.deepEqual(parsed('UPICW - Transaction UPICW20261128094531323'), { label: 'UPI cash withdrawal', role: 'principal', ref: 'UPICW20261128094531323' });
assert.deepEqual(parsed('Bill Payment - 67000290849'), { label: 'Bill Payment', role: 'principal', ref: '67000290849' });
assert.deepEqual(parsed('Bill Payment Commission - 67000290849'), { label: 'Bill Payment', role: 'commission', ref: '67000290849' });
assert.deepEqual(parsed('Bill Payment Failed & Refunded - 67000077784'), { label: 'Bill Payment', role: 'refund', ref: '67000077784' });
assert.deepEqual(parsed('Mobile Recharge - 6289089773'), { label: 'Mobile Recharge', role: 'principal', ref: '6289089773' });
assert.deepEqual(parsed('Recharge Commission - 6289089773'), { label: 'Recharge', role: 'commission', ref: '6289089773' });
assert.deepEqual(parsed('MOVE_TO - 426820110000415'), { label: 'Payout', role: 'principal', ref: '426820110000415' });
assert.deepEqual(parsed('MOVE_TO Charge 426820110000415'), { label: 'Payout charge', role: 'charge', ref: '426820110000415' });
assert.deepEqual(parsed('MOVE_TO Failed & Refund - 426820110000415'), { label: 'Payout', role: 'refund', ref: '426820110000415' });
assert.deepEqual(parsed('Refund of Move to Charge 426820110000415'), { label: 'Payout charge', role: 'refund', ref: '426820110000415' });
assert.deepEqual(parsed('Easebuzz Payment TxnID: PG7951472146370365'), { label: 'Payment gateway', role: 'principal', ref: 'PG7951472146370365' });
assert.deepEqual(parsed('Payment Mode Credit Card Card Category NA Status Success Amount Paid 1000 Service Charge - 30'), { label: 'Payment gateway', role: 'charge', ref: null });
assert.deepEqual(parsed('Account Verification - 426820110000415'), { label: 'Account verification', role: 'charge', ref: '426820110000415' });
assert.equal(parsed('TDS').role, 'tds');
// Older lines, seen on the Utility wallet: "Recharge" is not a charge.
assert.deepEqual(parsed('Recharge Commission'), { label: 'Recharge', role: 'commission', ref: null });
assert.deepEqual(parsed('Recharge Failed & Refunded: 67000320062'), { label: 'Recharge', role: 'refund', ref: '67000320062' });
assert.deepEqual(parsed('Recharge Failed & Refund Bill Payment - 67000352093'), { label: 'Recharge', role: 'refund', ref: '67000352093' });
assert.deepEqual(parsed('DMT Charge 02703211015895'), { label: 'DMT charge', role: 'charge', ref: '02703211015895' });
assert.equal(parsed('VPA Credit Charge').role, 'charge');
assert.deepEqual(parsed('Self Transfer from Primary Account'), { label: 'Self Transfer from Primary Account', role: 'internal', ref: null });

// A customer number repeats: the same amount wins, then the closest in time.
const bills = [
  { _id: 'a', amount: 500, createdAt: '2026-11-28T05:00:00Z', metadata: { caNumber: '67000290849' } },
  { _id: 'b', amount: 100, createdAt: '2026-11-28T09:00:00Z', metadata: { caNumber: '67000290849' } },
  { _id: 'c', amount: 100, createdAt: '2026-11-20T09:00:00Z', metadata: { caNumber: 67000290849 } },
];
const line = { ref: '67000290849', role: 'principal', amount: 100, date: '2026-11-28 14:31:00' };
assert.equal(pickMatch(line, bills)._id, 'b');
assert.equal(pickMatch(line, bills, new Set(['b']))._id, 'c', 'a number stored as a number still matches');
assert.equal(pickMatch({ ...line, ref: null }, bills), null);

// AEPS lines carry Icchhamati's own id: matched on amount and time (live shapes).
const aeps = [
  { _id: 'x', type: 'AEPS_WITHDRAWAL', amount: 2000, createdAt: '2026-11-28T14:56:30Z', metadata: { bankRRN: '633209756340' } },
  { _id: 'y', type: 'AEPS_WITHDRAWAL', amount: 2000, createdAt: '2026-11-28T14:40:00Z', metadata: { bankRRN: '633209760883' } },
  { _id: 'z', type: 'AEPS_WITHDRAWAL', amount: 1300, createdAt: '2026-11-28T14:56:45Z', metadata: {} },
];
const cw = { ref: '568948004766', label: 'AEPS cash withdrawal', role: 'principal', amount: 2000, date: '2026-11-28 20:26:49' };
assert.equal(pickMatch(cw, aeps)._id, 'x', 'same amount, closest in time');
assert.equal(pickMatch({ ...cw, role: 'commission', amount: 7.8 }, aeps)._id, 'z', 'a commission line takes the nearest moment');
assert.equal(pickMatch({ ...cw, date: '2026-11-28 21:00:00' }, aeps), null, 'never across more than five minutes');
assert.equal(pickMatch({ ...cw, label: 'Bill Payment' }, aeps), null, 'only AEPS services match by time');

// A payout's record holds transfer + fee; Icchhamati books only the transfer.
const payout = { _id: 'p', type: 'AEPS_SETTLEMENT', amount: 1011.8, createdAt: '2026-11-28T09:00:00Z', metadata: { bankAccount: '426820110000415', fee: 11.8 } };
assert.equal(pickMatch({ ref: '426820110000415', label: 'Payout', role: 'principal', amount: 1000, date: '2026-11-28 14:30:00' }, [payout])._id, 'p');
assert.equal(
  reconcileDay({ day: '2026-11-28', entries: [{ id: 1, ref: '426820110000415', label: 'Payout', role: 'principal', type: 'DR', amount: 1000, date: '2026-11-28 14:30:00' }], candidates: [payout], ours: [] }).matched,
  1,
  'the fee is not an amount mismatch'
);

// ------------------------------------------------------------ reconciliation
const t = (id, status, amount, extra = {}) => ({ _id: id, transactionId: id, type: 'AEPS_WITHDRAWAL', status, amount, createdAt: '2026-11-28T08:00:00Z', metadata: { bankRRN: id }, ...extra });
const e = (ref, amount, details = 'CW - Transaction') => ({ id: ref, ref, amount, type: 'CR', role: 'principal', date: '2026-11-28 13:30:00', details: `${details} ${ref}`, wallet: 'Trade Wallet' });
const rec = reconcileDay({
  day: '2026-11-28',
  entries: [e('R1', 2000), e('R2', 1000), e('R3', 500), e('R4', 300), e('R5', 100), { ...e('R5', 100), role: 'refund' }, e('R6', 900)],
  candidates: [t('R1', 'SUCCESS', 2000), t('R2', 'PROCESSING', 1000), t('R3', 'FAILED', 500), t('R4', 'SUCCESS', 400), t('R5', 'FAILED', 100)],
  ours: [t('R1', 'SUCCESS', 2000), t('R7', 'SUCCESS', 700)],
  now: Date.parse('2026-11-29T00:00:00Z'),
});
const kinds = Object.fromEntries(rec.issues.map((i) => [i.entry?.ref || i.ours.transactionId, i.kind]));
assert.equal(rec.matched, 2, 'R1 matches, and R5 failed with a refund line is consistent');
assert.deepEqual(kinds, { R2: 'stuck_ours', R3: 'failed_ours', R4: 'amount', R6: 'missing_ours', R7: 'missing_theirs' });
// Created in the last minutes of the day: may be booked tomorrow at Icchhamati, so not flagged.
assert.equal(
  reconcileDay({ day: '2026-11-28', entries: [], candidates: [], ours: [t('late', 'SUCCESS', 1, { createdAt: '2026-11-28T18:25:00Z' })], now: Date.parse('2026-11-30T00:00:00Z') }).issues.length,
  0
);

// ------------------------------------------------------------- day's profit
const stmt = (details, type, amount) => ({ ...parseLedgerDetails(details), details, type, amount });
const earn = dayEarnings(
  [
    stmt('CW - Transaction 568948004766', 'CR', 2000),
    stmt('CW - Commission 568948004766', 'CR', 7.8),
    stmt('MOVE_TO - 426820110000415', 'DR', 1000),
    stmt('MOVE_TO Charge 426820110000415', 'DR', 3.7),
    stmt('MOVE_TO Charge 426820110000416', 'DR', 3.7),
    stmt('Refund of Move to Charge 426820110000416', 'CR', 3.7),
    stmt('MOVE_TO - 426820110000416', 'DR', 25000),
    stmt('MOVE_TO Failed & Refund - 426820110000416', 'CR', 25000),
    stmt('TDS', 'DR', 0.02),
  ],
  [
    // ₹2,000 withdrawal: retailer 0.30%, distributor 0.10% (₹1.96 net + ₹0.04 TDS), admin credited from the assumed 0.45%.
    { type: 'AEPS_WITHDRAWAL', amount: 2000, commissions: { retailerEarned: 6, distributorEarned: 1.96, distributorTds: 0.04, adminEarned: 1 } },
    // Settlement: ₹10 fee + ₹1.80 GST on top of the ₹1,000 transfer.
    { type: 'AEPS_SETTLEMENT', amount: 1011.8, commissions: {}, metadata: { fee: 11.8, gstAmount: 1.8 } },
  ],
);
const aepsRow = earn.services.find((r) => r.service === 'AEPS cash withdrawal');
assert.deepEqual(
  [aepsRow.iccCount, aepsRow.iccAmount, aepsRow.iccEarned, aepsRow.portalCount, aepsRow.portalAmount, aepsRow.retailerCommission, aepsRow.kept],
  [1, 2000, 7.8, 1, 2000, 6, 1.8],
  'Icchhamati paid 7.80, the retailer got 6.00: we kept 1.80 (distributor left out)'
);
const payoutRow = earn.services.find((r) => r.service === 'Payout');
assert.equal(payoutRow.iccEarned, -3.7, 'a refunded charge is no cost');
assert.deepEqual([payoutRow.iccCommission, payoutRow.iccCharges], [0, 3.7]);
assert.equal(payoutRow.portalAmount, 1000, 'what the retailer moved, without our fee');
assert.deepEqual([payoutRow.iccCount, payoutRow.iccAmount], [1, 1000], 'a payout Icchhamati reversed does not count');
assert.equal(payoutRow.kept, 6.3, '₹10 fee without GST, less Icchhamati’s 3.70');
assert.equal(earn.kept, 8.08, 'less the TDS Icchhamati withheld');

// ---------------------------------------------------------- low-balance alert
const w = (id, available) => ({ id, name: `W${id}`, available });
let state = lowBalanceChanges([w(1, 900), w(2, 5000)], { thresholds: { 1: 1000, 2: 1000 }, alerted: {} }, new Date('2026-11-28T00:00:00Z'));
assert.deepEqual(state.crossed.map((x) => x.id), [1]);
state = lowBalanceChanges([w(1, 800)], { thresholds: { 1: 1000 }, alerted: state.alerted });
assert.equal(state.crossed.length, 0, 'one alert per drop, not one every ten minutes');
state = lowBalanceChanges([w(1, 1500)], { thresholds: { 1: 1000 }, alerted: state.alerted });
assert.deepEqual(state.alerted, {}, 'back above the line re-arms the alert');

// Side by side: principal and commission of one recharge share one row; a
// transaction no line claims still shows, alone.
{
  const recharge = { _id: 'r1', transactionId: 'T1', type: 'RECHARGE', amount: 100, createdAt: new Date('2026-11-28T04:30:10Z'), metadata: { caNumber: '9876543210' } };
  const lonely = { _id: 'r2', transactionId: 'T2', type: 'RECHARGE', amount: 50, createdAt: new Date('2026-11-28T03:00:00Z'), metadata: { caNumber: '1111111111' } };
  const line = (id, details, type, amount) => ({ id, ...parseLedgerDetails(details), details, type, amount, date: '2026-11-28 10:00:15' });
  const rows = pairDay({
    entries: [line(1, 'Recharge - 9876543210', 'DR', 100), line(2, 'Recharge Commission - 9876543210', 'CR', 2), line(3, 'TDS', 'DR', 0.04)],
    candidates: [recharge],
    ours: [recharge, lonely],
  });
  assert.deepEqual(rows.map((r) => [r.entries.map((e) => e.id), r.txn?.transactionId ?? null]), [[[1, 2], 'T1'], [[3], null], [[], 'T2']]);
}

// AEPS: Icchhamati's own id is in none of our records. The commission follows
// its principal by that id, not whichever withdrawal sits nearest in time.
{
  const cw = (id, amount, iso) => ({ _id: id, transactionId: id, type: 'AEPS_WITHDRAWAL', amount, createdAt: new Date(iso), metadata: {} });
  const a = cw('A', 1000, '2026-11-28T04:14:00Z');
  const b = cw('B', 2000, '2026-11-28T04:15:00Z');
  const line = (id, details, amount, date) => ({ id, ...parseLedgerDetails(details), details, type: 'CR', amount, date });
  const rows = pairDay({
    entries: [
      line(4, 'CW - Commission 111', 3, '2026-11-28 09:45:10'),
      line(3, 'CW - Transaction 222', 2000, '2026-11-28 09:45:05'),
      line(2, 'CW - Transaction 111', 1000, '2026-11-28 09:44:05'),
    ],
    candidates: [a, b],
    ours: [a, b],
  });
  assert.deepEqual(rows.map((r) => [r.txn.transactionId, r.entries.map((e) => e.id)]), [['B', [3]], ['A', [2, 4]]]);
}

// Cash deposit, live 2026-12-01: each failed deposit is a debit then a refund,
// keyed by the customer's Aadhaar, the same Aadhaar three times in a row.
assert.deepEqual(parsed('CD - Transaction Failled & Refund - 810737045026'), { label: 'AEPS cash deposit', role: 'refund', ref: '810737045026' });
{
  const cd = (id, iso) => ({ _id: id, transactionId: id, type: 'AEPS_DEPOSIT', status: 'FAILED', amount: 4000, createdAt: new Date(iso), metadata: {} });
  const ours = [cd('A', '2026-12-01T06:43:50Z'), cd('B', '2026-12-01T06:44:48Z'), cd('C', '2026-12-01T06:45:22Z')];
  const line = (id, details, type, date) => ({ id, ...parseLedgerDetails(details), details, type, amount: 4000, date });
  const rows = pairDay({
    entries: [
      line(6, 'CD - Transaction Failled & Refund - 810737045026', 'CR', '2026-12-01 12:15:30'),
      line(5, 'CD - Transaction 810737045026', 'DR', '2026-12-01 12:15:22'),
      line(4, 'CD - Transaction Failled & Refund - 810737045026', 'CR', '2026-12-01 12:14:51'),
      line(3, 'CD - Transaction 810737045026', 'DR', '2026-12-01 12:14:49'),
      line(2, 'CD - Transaction Failled & Refund - 810737045026', 'CR', '2026-12-01 12:13:53'),
      line(1, 'CD - Transaction 810737045026', 'DR', '2026-12-01 12:13:50'),
    ],
    candidates: ours,
    ours,
  });
  assert.deepEqual(rows.map((r) => [r.txn?.transactionId, r.entries.map((e) => e.id)]), [['C', [5, 6]], ['B', [3, 4]], ['A', [1, 2]]]);
}

// Admin only.
for (const handler of [getStatusCheck, setLowBalanceAlert, getSideBySide]) {
  let c;
  await handler({ user: { role: 'retailer' }, query: {}, body: {} }, { status: (x) => ((c = x), { json: () => {} }) });
  assert.equal(c, 403);
}

console.log('adminIcchhamati tests passed');
