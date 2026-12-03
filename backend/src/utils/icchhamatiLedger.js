/**
 * Reading Icchhamati's wallet statement.
 *
 * A statement line carries no structured reference, only a `details` string
 * such as "CW - Transaction 568948004766" or "Bill Payment - 67000290849". The
 * reference inside it is whatever Icchhamati keyed the entry by: the bank RRN
 * for AEPS, the order id for UPI cash withdrawal and the payment gateway, the
 * customer number for a recharge or bill, the account number for a payout.
 * These rules turn a line into { label, role, ref } so it can be matched to one
 * of our transactions.
 *
 * role: principal (the money of the service itself), commission, charge,
 *       refund, tds, internal (moves inside our own account, no reference).
 */

const AEPS_CODES = {
  CW: 'AEPS cash withdrawal',
  CD: 'AEPS cash deposit',
  MS: 'AEPS mini statement',
  BE: 'AEPS balance enquiry',
  AP: 'Aadhaar Pay',
  MATM: 'Micro ATM',
  UPICW: 'UPI cash withdrawal',
};

const RULES = [
  [/^MOVE_TO Failed & Refund\s*-\s*(?<ref>\S+)/i, () => 'Payout', 'refund'],
  [/^Refund of Move to Charge\s*-?\s*(?<ref>\S+)/i, () => 'Payout charge', 'refund'],
  [/^MOVE_TO Charge\s*-?\s*(?<ref>\S+)/i, () => 'Payout charge', 'charge'],
  [/^MOVE_TO\s*-\s*(?<ref>\S+)/i, () => 'Payout', 'principal'],
  // "CD - Transaction Failled & Refund - <aadhaar>": Icchhamati's spelling, the reversal of a failed AEPS debit.
  [/^(?<code>[A-Z]{2,5})\s*-\s*Transaction\s+Fail+ed\s*&\s*Refund\s*-\s*(?<ref>\S+)/i, (g) => AEPS_CODES[g.code] || g.code, 'refund'],
  [/^(?<code>[A-Z]{2,5})\s*-\s*Transaction\s+(?<ref>\S+)/, (g) => AEPS_CODES[g.code] || g.code, 'principal'],
  [/^(?<code>[A-Z]{2,5})\s*-\s*Commission\s+(?<ref>\S+)/, (g) => AEPS_CODES[g.code] || g.code, 'commission'],
  [/^Easebuzz Payment TxnID:\s*(?<ref>\S+)/i, () => 'Payment gateway', 'principal'],
  // "Payment Mode Credit Card Card Category NA Status Success Amount Paid 1000 Service Charge - 30": the gateway's fee, no reference.
  [/^Payment Mode\b.*\bService Charge\b/i, () => 'Payment gateway', 'charge'],
  [/^(?<label>Account|Pan|Aadhar|Aadhaar) Verification\s*-\s*(?<ref>\S+)/i, (g) => `${g.label} verification`, 'charge'],
  // "Bill Payment Failed & Refunded - X", "Recharge Failed & Refunded: X", "Recharge Failed & Refund Bill Payment - X".
  [/^(?<label>[A-Za-z ]+?) Failed & Refund(?:ed)?\b.*?(?<ref>[A-Za-z0-9]{6,})?$/i, (g) => g.label, 'refund'],
  [/^(?<label>[A-Za-z ]+?) Commission(?:\s*-\s*(?<ref>\S+))?$/i, (g) => g.label, 'commission'],
  [/^(?<label>[A-Za-z ]+?) Charge\s*-?\s*(?<ref>[A-Za-z0-9]{6,})$/i, (g) => `${g.label} charge`, 'charge'],
  [/^(?<label>[A-Za-z ]+?)\s*-\s*(?<ref>[A-Za-z0-9]{6,})$/, (g) => g.label, 'principal'],
];

export const parseLedgerDetails = (details) => {
  const text = String(details ?? '').trim();
  if (/^TDS\b/i.test(text)) return { label: 'TDS', role: 'tds', ref: null };
  for (const [pattern, label, role] of RULES) {
    const m = text.match(pattern);
    if (m) return { label: label(m.groups), role, ref: m.groups?.ref ?? null };
  }
  // A whole word: "Recharge" is not a charge.
  if (/\bcharge\b/i.test(text)) return { label: text, role: 'charge', ref: null };
  return { label: text || 'Entry', role: 'internal', ref: null };
};

/** Icchhamati stamps entries in IST without a zone: "2026-11-28 20:26:49". */
export const istDate = (value) => {
  if (!value) return null;
  const d = new Date(`${String(value).trim().replace(' ', 'T')}+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Where our transactions keep the references Icchhamati writes into a statement line. */
export const MATCH_FIELDS = [
  'transactionId',
  'metadata.bankRRN',
  'metadata.fpTransactionId',
  'metadata.rrn',
  'metadata.providerRef',
  'metadata.providerTxnId',
  'metadata.orderId',
  'metadata.operatorTxnId',
  'metadata.partnerRequestId',
  'metadata.fingpayTxnId',
  'metadata.caNumber',
  'metadata.billNumber',
  'metadata.utr',
  'metadata.refid',
  'metadata.beneficiaryAccount',
  'metadata.bankAccount',
];

/**
 * AEPS lines carry Icchhamati's own id, which none of our records ever see (we
 * hold the bank RRN and Fingpay's id). Those lines are matched by service,
 * amount and time instead: the credit is booked the moment the bank answers.
 */
export const TIME_MATCH = {
  'AEPS cash withdrawal': ['AEPS_WITHDRAWAL'],
  'AEPS cash deposit': ['AEPS_DEPOSIT'],
  'Aadhaar Pay': ['AADHAAR_PAY'],
  'Micro ATM': ['MATM'],
};
export const TIME_MATCH_TYPES = [...new Set(Object.values(TIME_MATCH).flat())];
const PRINCIPAL_WINDOW_MS = 5 * 60 * 1000;
const OTHER_WINDOW_MS = 2 * 60 * 1000;

/**
 * What reached Icchhamati for a transaction. A payout's record holds the whole
 * debit, transfer plus our fee, while Icchhamati books only the transfer.
 */
const PAYOUT_TYPES = ['AEPS_SETTLEMENT', 'DMT', 'DIRECT_PAYOUT'];
export const sentAmount = (t) =>
  PAYOUT_TYPES.includes(t.type)
    ? Number(t.amount) - Number(t.metadata?.fee ?? t.commissions?.chargeDeducted ?? 0)
    : Number(t.amount);

const valueAt = (doc, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), doc);

export const refsOf = (txn) =>
  [...new Set(MATCH_FIELDS.map((f) => valueAt(txn, f)).filter((v) => v !== undefined && v !== null && v !== '').map(String))];

/** Values to look a reference up by: stored as text, or as a number by older flows. */
export const refVariants = (refs) =>
  refs.flatMap((r) => (/^\d{1,15}$/.test(r) ? [r, Number(r)] : [r]));

/**
 * The transaction of ours a statement line is about, from `txns` (candidates
 * that share any reference with the batch). A customer number or bank account
 * repeats across transactions, so the closest in time wins, and for money lines
 * the one with the same amount first. `used` keeps two lines from claiming the
 * same transaction.
 */
export const pickMatch = (entry, txns, used = new Set()) => {
  if (!entry.ref) return null;
  const at = istDate(entry.date)?.getTime() ?? Date.now();
  const sameAmount = (t) => Math.abs(sentAmount(t) - Number(entry.amount)) < 0.01;
  const gap = (t) => Math.abs(new Date(t.createdAt) - at);
  const free = txns.filter((t) => !used.has(String(t._id)));
  const byRef = free
    .filter((t) => refsOf(t).includes(String(entry.ref)))
    .sort((a, b) => {
      if (entry.role === 'principal' && sameAmount(a) !== sameAmount(b)) return sameAmount(a) ? -1 : 1;
      return gap(a) - gap(b);
    });
  if (byRef[0]) return byRef[0];

  const types = TIME_MATCH[entry.label];
  if (!types) return null;
  // The money line has the transaction's amount; a commission or refund line only its moment.
  const principal = entry.role === 'principal';
  const window = principal ? PRINCIPAL_WINDOW_MS : OTHER_WINDOW_MS;
  return free
    .filter((t) => types.includes(t.type) && gap(t) <= window && (!principal || sameAmount(t)))
    .sort((a, b) => gap(a) - gap(b))[0] || null;
};

/** Our transaction types under the service name the statement uses. */
const SERVICE_OF_TYPE = {
  AEPS_WITHDRAWAL: 'AEPS cash withdrawal',
  AEPS_DEPOSIT: 'AEPS cash deposit',
  AEPS_MINI_STATEMENT: 'AEPS mini statement',
  AEPS_BALANCE_ENQUIRY: 'AEPS balance enquiry',
  AADHAAR_PAY: 'Aadhaar Pay',
  MATM: 'Micro ATM',
  UPI_CASH_WITHDRAWAL: 'UPI cash withdrawal',
  BILL_PAYMENT: 'Bill Payment',
  RECHARGE: 'Recharge',
  AEPS_SETTLEMENT: 'Payout',
  DMT: 'Payout',
  PG_COLLECTION: 'Payment gateway',
  ACCOUNT_VERIFICATION: 'Account verification',
};

/** Statement labels folded onto one service: a payout's charge is the payout's cost. */
const serviceOfLabel = (label) => {
  if (label === 'Payout charge') return 'Payout';
  if (/^(Mobile|DTH) Recharge$/i.test(label)) return 'Recharge';
  return label;
};

/** What we charged the retailer for a transaction, GST excluded (that is owed, not earned). */
export const chargeCollected = (t) => {
  const m = t.metadata || {};
  if (t.type === 'AEPS_SETTLEMENT') return Number(m.fee || 0) - Number(m.gstAmount || 0);
  if (t.type === 'DMT') return m.dmtFee !== undefined ? Number(m.dmtFee) : Number(t.commissions?.chargeDeducted || 0) - Number(m.dmtGst || 0);
  if (t.type === 'ACCOUNT_VERIFICATION') return Number(t.amount || 0);
  return Number(t.commissions?.chargeDeducted || 0);
};

const r2 = (n) => Math.round(n * 100) / 100;

/**
 * One day from the admin's side, per service: what went through Icchhamati and
 * what Icchhamati paid for it (commission less its charges), what retailers did
 * on our portal and the commission we paid them, and what we kept.
 *
 * ponytail: distributor commission is left out on purpose (admin asked for the
 * retailer view only); add c.distributorEarned + c.distributorTds to `paid` to
 * count it.
 */
export const dayEarnings = (entries, ours) => {
  const rows = {};
  const row = (service) =>
    (rows[service] ||= { service, iccCount: 0, iccAmount: 0, iccCommission: 0, iccCharges: 0, iccEarned: 0, portalCount: 0, portalAmount: 0, retailerCommission: 0, chargesCollected: 0 });
  let tds = 0;

  for (const e of entries) {
    const sign = e.type === 'CR' ? 1 : -1;
    if (e.role === 'tds') tds -= sign * e.amount;
    else if (e.role === 'principal') {
      const r = row(serviceOfLabel(e.label));
      r.iccCount += 1;
      r.iccAmount += e.amount;
    } else if (e.role === 'commission') row(serviceOfLabel(e.label)).iccCommission += sign * e.amount;
    else if (e.role === 'charge') row(serviceOfLabel(e.label)).iccCharges -= sign * e.amount;
    else if (e.role === 'refund' && /charge/i.test(e.label)) row(serviceOfLabel(e.label)).iccCharges -= e.amount;
    else if (e.role === 'refund') {
      // A failed transaction Icchhamati reversed did not happen.
      const r = row(serviceOfLabel(e.label));
      r.iccCount -= 1;
      r.iccAmount -= e.amount;
    }
  }

  for (const t of ours) {
    const r = row(SERVICE_OF_TYPE[t.type] || t.type);
    r.portalCount += 1;
    r.portalAmount += t.type === 'ACCOUNT_VERIFICATION' ? 0 : sentAmount(t);
    r.retailerCommission += Number(t.commissions?.retailerEarned || 0);
    r.chargesCollected += chargeCollected(t);
  }

  const services = Object.values(rows)
    .map((r) => {
      r.iccEarned = r.iccCommission - r.iccCharges;
      const out = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? r2(v) : v]));
      out.kept = r2(r.iccEarned - r.retailerCommission + r.chargesCollected);
      return out;
    })
    // Balance enquiries and the like move no money and earn nothing: no row.
    .filter((r) => r.iccAmount || r.portalAmount || r.iccEarned || r.retailerCommission || r.chargesCollected)
    .sort((a, b) => b.portalAmount + b.iccAmount - (a.portalAmount + a.iccAmount));

  const sum = (k) => r2(services.reduce((a, r) => a + r[k], 0));
  return {
    services,
    tds: r2(tds),
    totals: {
      iccCount: sum('iccCount'),
      iccAmount: sum('iccAmount'),
      iccCommission: sum('iccCommission'),
      iccCharges: sum('iccCharges'),
      iccEarned: sum('iccEarned'),
      portalCount: sum('portalCount'),
      portalAmount: sum('portalAmount'),
      retailerCommission: sum('retailerCommission'),
      chargesCollected: sum('chargesCollected'),
    },
    kept: r2(sum('kept') - tds),
  };
};
