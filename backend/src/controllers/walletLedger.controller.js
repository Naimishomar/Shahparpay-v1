import MainWallet from '../models/mainWallet.model.js';
import AepsWallet from '../models/aepsWallet.model.js';
import Transaction from '../models/transaction.model.js';
import { PaysprintAepsWallet, PaysprintMainWallet } from '../models/paysprintWallet.model.js';
import { usesAepsProvider } from '../utils/services.js';
import { ENQUIRY_TYPES } from '../utils/aepsEnquiry.js';

// Credit types where the wallet receives the transaction amount PLUS the
// retailer's commission (verified against applyAepsWithdrawalSuccess).
const CREDIT_WITH_COMMISSION = new Set(['AEPS_WITHDRAWAL', 'MATM', 'UPI_CASH_WITHDRAWAL']);

// Credit types where the wallet receives only the transaction amount
// (topups, refunds and AadhaarPay never earn commission on the ledger).
const CREDIT_AMOUNT_ONLY = new Set([
  'AADHAAR_PAY',
  'WALLET_TOPUP',
  // The ₹10 of a self signup's onboarding charge that lands in the Utility wallet; the row's amount is that ₹10.
  'SIGNUP_FEE',
  'DIRECT_PAYOUT_REFUND',
  'AEPS_DEPOSIT_REFUND',
  'FUND_REQUEST',
  'REFUND',
  // A customer paid the retailer through the payment gateway; the whole amount
  // lands in the Main wallet once the payment verifies (see collect.controller.js).
  'PG_COLLECTION',
  // Also an inflow, and it was missing here: the customer pays the retailer over
  // a UPI QR and finalizeUpiCashout credits MAIN with the full amount. Falling
  // through to the default debit made the ledger subtract money the wallet had
  // just received, so a retailer's reconstructed balance drifted by twice the
  // value of every UPI collection.
]);

// eSevaTech PAN flows debit the fee and credit the rate-card commission
// (see applyWalletImpact in panEseva.controller.js).
const PAN_ESEVA_TYPES = new Set(['PAN_SERVICE', 'PAN_COUPON']);

const MONEY_MOVING_STATUSES = ['SUCCESS', 'REFUNDED', 'APPROVED'];

// Which wallet each transaction actually moves money in/out of.
// Verified against the controllers: daily auth (MAIN), PAN (debitMainWallet),
// ITR (MAIN), GST_REGISTRATION (MAIN), AEPS_SETTLEMENT (AEPS), etc.
// Shown under Icchhamati's names: MAIN is the Utility Wallet, AEPS the Trade Wallet.
const WALLET_LABELS = {
  AEPS_WITHDRAWAL: 'Trade',
  AADHAAR_PAY: 'Trade',
  UPI_CASH_WITHDRAWAL: 'Trade',
  MATM: 'Trade',
  AEPS_SETTLEMENT: 'Trade',
  AEPSTOMAIN: 'Trade→Utility',
  QRTO_MAIN: 'QR→Utility',
};

// Rows tagged provider 'paysprint' move only PaySprint's wallets: its charges
// (walletType PS_MAIN) the Main one, AEPSTOMAIN both, everything else AEPS.
export const isPaysprintTxn = (tx) => tx.metadata?.provider === 'paysprint';

export const getWalletLabel = (tx) => {
  if (isPaysprintTxn(tx)) {
    if (tx.type === 'AEPSTOMAIN') return 'PaySprint AEPS→Main';
    return tx.metadata?.walletType === 'PS_MAIN' ? 'PaySprint Main' : 'PaySprint AEPS';
  }
  if (tx.type === 'QRTO_MAIN' && tx.metadata?.walletType === 'AEPS') return 'QR→Trade';
  if (tx.metadata?.walletType === 'AEPS' && !WALLET_LABELS[tx.type]) return 'Trade';
  return WALLET_LABELS[tx.type] || 'Utility';
};

const TXNTYPE_LABELS = {
  AEPS_WITHDRAWAL: 'AEPS Withdrawal',
  MATM: 'MATM Withdrawal',
  AADHAAR_PAY: 'AadhaarPay',
  UPI_CASH_WITHDRAWAL: 'UPI Cash Withdrawal',
  WALLET_TOPUP: 'Wallet Topup',
  SIGNUP_FEE: 'Signup Credit',
  RECHARGE: 'Recharge',
  BILL_PAYMENT: 'BBPS',
  DMT: 'DMT',
  AEPS_SETTLEMENT: 'Settlement',
  DIRECT_PAYOUT: 'Direct Payout',
  AEPS_DEPOSIT: 'AEPS Deposit',
  PAN_CARD: 'PAN Card',
  PAN_SERVICE: 'PAN Service',
  PAN_COUPON: 'PAN Coupon',
  LEAD: 'Lead Commission',
  ITR: 'ITR',
  GST_REGISTRATION: 'GST Registration',
  DAILY_AUTH_CHARGE: 'Daily Auth',
  MERCHANT_ONBOARDING_CHARGE: 'Onboarding Charge',
  ACCOUNT_VERIFICATION: 'Account Verification',
  AEPSTOMAIN: 'Trade → Utility Transfer',
  QRTO_MAIN: 'QR Wallet Transfer',
  DIRECT_PAYOUT_REFUND: 'Refund',
  AEPS_DEPOSIT_REFUND: 'Refund',
  FUND_REQUEST: 'Fund Request',
  FUND_TRANSFER: 'Fund Transfer',
  STD_PAN_CARD: 'PAN Card',
  PG_COLLECTION: 'Payment Collected',
};

const toNumber = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const round2 = (v) => Math.round(toNumber(v) * 100) / 100;

// Refund rows are identified by a `REF-` or `REFUND-` transaction-id prefix
// (AEPS/DIRECT_PAYOUT refunds use `REF-`; historical ITR refunds used `REFUND-`
// and still exist in the database). Both must be recognized so refund credits are
// not miscounted as debits.
const isRefundTxnId = (id) => /^REF(UND)?-/.test(String(id || ''));

export const getNarration = (tx) => {
  const m = tx.metadata || {};
  const isRefund = isRefundTxnId(tx.transactionId);
  if (isRefund)
    return `Refund ${m.originalTxn ? 'for ' + m.originalTxn : 'for failed transaction'}`;

  switch (tx.type) {
    case 'AEPS_WITHDRAWAL':
    case 'AADHAAR_PAY':
      return `Aadhaar *${m.aadhaar ? String(m.aadhaar).slice(-4) : 'N/A'} withdrawal`;
    case 'UPI_CASH_WITHDRAWAL':
      return `UPI cash withdrawal${m.mobile ? ' from ' + m.mobile : ''}${m.bankRRN ? ' RRN ' + m.bankRRN : ''}`;
    case 'MATM':
      return `MATM cash withdrawal${m.bankRRN ? ' RRN ' + m.bankRRN : ''}`;
    case 'WALLET_TOPUP':
      return `Wallet Top-up ${m.utr ? 'UTR ' + m.utr : ''}`.trim();
    case 'SIGNUP_FEE':
      return `Onboarding charge ₹${m.paidAmount || 99} paid; onboarding credit`;
    case 'RECHARGE':
      // `operator` is the provider's numeric code ("11"); the name is what a person reads.
      return `${m.operatorName || 'Recharge'} ${m.caNumber || ''}`.trim();
    case 'BILL_PAYMENT':
      return `${m.mode ? m.mode + ' ' : ''}Bill Payment ${m.caNumber || ''}`.trim();
    case 'DMT':
      return `DMT A/C ${m.beneficiaryAccount || 'N/A'}`;
    case 'AEPS_SETTLEMENT':
      return `${m.provider === 'paysprint' ? 'PaySprint AEPS Wallet' : 'Trade Wallet'} Settlement A/C ${m.bankAccount || m.accountNumber || 'N/A'}`;
    case 'DIRECT_PAYOUT':
      return `Direct Payout A/C ${m.bankAccount || m.accountNumber || 'N/A'}`;
    case 'AEPS_DEPOSIT':
      return (
        `AEPS Deposit ${m.aadhaar ? '*' + String(m.aadhaar).slice(-4) : ''}`.trim() ||
        'AEPS Deposit'
      );
    case 'PAN_CARD':
    case 'PAN_SERVICE':
    case 'PAN_COUPON':
    case 'STD_PAN_CARD':
      return `PAN Application ${m.name || ''}`.trim();
    case 'ITR':
      return `TaxSuite Filing ${m.name || ''}`.trim();
    case 'GST_REGISTRATION':
      return `GST Registration ${m.name || ''}`.trim();
    case 'DAILY_AUTH_CHARGE':
      return 'Daily 2FA Auth Charge';
    case 'ACCOUNT_VERIFICATION':
      return `Account Verification A/C ${m.beneficiaryAccount || 'N/A'}`;
    case 'MERCHANT_ONBOARDING_CHARGE':
      return `PaySprint onboarding charge${m.requestId ? ' ref ' + m.requestId : ''}`;
    case 'AEPSTOMAIN':
      return m.provider === 'paysprint'
        ? 'PaySprint AEPS Wallet → PaySprint Main Wallet Transfer'
        : 'Trade Wallet → Utility Wallet Transfer';
    case 'QRTO_MAIN':
      return `QR Wallet → ${m.walletType === 'AEPS' ? 'Trade' : 'Utility'} Wallet Transfer`;
    default:
      return tx.type ? String(tx.type).replace(/_/g, ' ') : 'Transaction';
  }
};

/**
 * Splits a transaction's retailer commission into gross, TDS (2%) and the net
 * actually credited to the wallet. The wallet is credited with the commission
 * that was ACTUALLY paid at the time of the transaction, which is the value
 * stored under `commissions.retailerEarned` (gross; TDS tracked separately) —
 * NOT a slab recomputation from the amount. Historical rows predating
 * commission tracking store 0 even for large amounts (the wallet received no
 * commission then), so recomputing from the slab would over-credit AEPS.
 * GST is no longer deducted from commission — only 2% TDS.
 */
const getCommissionSplit = (tx) => {
  const stored = toNumber(tx.commissions?.retailerEarned);
  const gross = round2(stored);
  // The rate is configurable, so a row booked at a different one must report the
  // TDS it actually had. Rows from before the field existed fall back to 2%,
  // except cash-deposit and PAN commission, which were credited in full then.
  const storedTds = tx.commissions?.retailerTds;
  const fallback = tx.type === 'AEPS_DEPOSIT' || PAN_ESEVA_TYPES.has(tx.type) ? 0 : gross * 0.02;
  const tds = round2(
    storedTds === undefined || storedTds === null ? fallback : toNumber(storedTds)
  );
  const net = round2(gross - tds);
  return { gross, tds, net };
};

/**
 * Net effect of a transaction on EACH wallet independently.
 * `main` = change to the Main wallet, `aeps` = change to the AEPS wallet.
 * Positive = money in, negative = money out. AEPSTOMAIN moves AEPS → Main.
 * Commission is credited NET of 2% TDS.
 */
export const getWalletDeltas = (tx) => {
  const delta = typeDeltas(tx);
  // PaySprint rows, in PaySprint's own pair: main = PaySprint Main, aeps =
  // PaySprint AEPS. A deposit debits "main" by type, but PaySprint deposits are
  // paid from PaySprint AEPS; only its charges (PS_MAIN) touch PaySprint Main.
  if (isPaysprintTxn(tx)) {
    if (tx.type === 'AEPSTOMAIN') {
      // Held or failed, the AEPS side was debited but Main never credited;
      // its refund puts the AEPS side back.
      const amount = round2(Math.abs(toNumber(tx.amount)));
      if (isRefundTxnId(tx.transactionId)) return { main: 0, aeps: amount };
      return tx.status === 'SUCCESS' ? delta : { main: 0, aeps: -amount };
    }
    const total = round2(delta.main + delta.aeps);
    return tx.metadata?.walletType === 'PS_MAIN' ? { main: total, aeps: 0 } : { main: 0, aeps: total };
  }
  // Since the Icchhamati wallet sync, DMT, direct payout, add money and fund
  // requests book to the Trade (AEPS) wallet. Their rows say
  // so in metadata.walletType; older rows say MAIN and stay on Main.
  if (tx.metadata?.walletType === 'AEPS' && delta.aeps === 0 && delta.main !== 0) {
    return { ...delta, main: 0, aeps: delta.main };
  }
  return delta;
};

const typeDeltas = (tx) => {
  if (ENQUIRY_TYPES.includes(tx.type)) return { main: 0, aeps: 0 };
  const amount = toNumber(tx.amount);
  const { net } = getCommissionSplit(tx);
  const isRefund = isRefundTxnId(tx.transactionId);

  // Counter-QR proceeds used to land in a separate QR wallet. Since the
  // Icchhamati sync they credit Main (walletType MAIN) like payment links,
  // and fall through to the inflow rule below.
  if (tx.type === 'PG_COLLECTION' && tx.metadata?.collectionChannel === 'QR' && tx.metadata?.walletType !== 'MAIN') {
    return { main: 0, aeps: 0, qr: round2(amount) };
  }

  // Refund entries always credit back to the same wallet the original used.
  if (isRefund) {
    if (
      tx.type === 'AEPS_WITHDRAWAL' ||
      tx.type === 'AADHAAR_PAY' ||
      tx.type === 'AEPS_SETTLEMENT'
    ) {
      return { main: 0, aeps: round2(amount) };
    }
    return { main: round2(amount), aeps: 0 };
  }

  // Internal transfer AEPS → Main (legacy records).
  if (tx.type === 'AEPSTOMAIN') {
    return { main: round2(amount), aeps: round2(-amount) };
  }

  // Internal transfer QR Wallet → Main.
  if (tx.type === 'QRTO_MAIN') {
    return { main: round2(amount), aeps: 0, qr: round2(-amount) };
  }

  // An approved lead moves no principal; only its commission is credited.
  if (tx.type === 'LEAD') {
    return { main: net, aeps: 0 };
  }

  // AEPS wallet credits.
  if (CREDIT_WITH_COMMISSION.has(tx.type)) {
    return { main: 0, aeps: round2(amount + net) };
  }
  if (tx.type === 'AADHAAR_PAY') {
    return { main: 0, aeps: round2(amount) };
  }

  // AEPS wallet debit (settlement).
  if (tx.type === 'AEPS_SETTLEMENT') {
    return { main: 0, aeps: round2(-amount) };
  }

  // Everything else moves money in/out of the Main wallet.
  if (CREDIT_AMOUNT_ONLY.has(tx.type)) {
    return { main: round2(amount), aeps: 0 };
  }

  // Debit types: money leaves the Main wallet, retailer commission (if any)
  // is credited back net of TDS.
  return { main: round2(-amount + net), aeps: 0 };
};

/**
 * Every row that moved one user's wallets, oldest first: money-moving
 * transactions, payouts locked before they settled, and the refunds
 * resolveTransaction made without a row of their own. `since` keeps only rows
 * from then on; anchored backward to the live balance, that is enough.
 */
export const ledgerSourceFor = async (userId, since, provider) => {
  // One provider's wallets at a time: by default Icchhamati's Utility / Trade,
  // which PaySprint rows never touch; with 'paysprint', only PaySprint's.
  const after = {
    ...(since ? { createdAt: { $gte: since } } : {}),
    'metadata.provider': provider === 'paysprint' ? 'paysprint' : { $ne: 'paysprint' },
  };
  const query = {
    userId,
    ...after,
    status: { $in: MONEY_MOVING_STATUSES },
    type: { $nin: ENQUIRY_TYPES },
  };

  const transactions = await Transaction.find(query).sort({ createdAt: 1 }).lean();

  // Failed/pending AEPS_SETTLEMENT and DIRECT_PAYOUT transactions moved
  // money at lock time (lockFundsForTransaction) even though they never
  // reached SUCCESS. Their refunds come back either as REF- rows (already
  // in the money-moving set above) or via resolveTransaction (flagged with
  // metadata.refundStatus = COMPLETED, which creates NO transaction row).
  // Include the original debits + synthesized resolveTransaction credits so
  // the reconstruction reconciles exactly with the live wallet balances.
  const refRows = await Transaction.find({ userId, ...after, transactionId: /^REF(UND)?-/ }).lean();
  const refOriginalIds = new Set();
  for (const r of refRows) {
    if (r.metadata?.originalTxn) refOriginalIds.add(String(r.metadata.originalTxn));
    refOriginalIds.add(String(r.transactionId).replace(/^REF(UND)?-/, ''));
  }

  const pendingLocks = await Transaction.find({
    userId,
    ...after,
    // AEPSTOMAIN: a PaySprint transfer holds the AEPS side before PaySprint answers.
    type: { $in: ['AEPS_SETTLEMENT', 'DIRECT_PAYOUT', 'AEPS_DEPOSIT', 'AEPSTOMAIN'] },
    status: { $nin: MONEY_MOVING_STATUSES },
  })
    .sort({ createdAt: 1 })
    .lean();

  const ledgerSource = [...transactions];
  for (const t of pendingLocks) {
    ledgerSource.push(t);
    const refundedViaResolve =
      t.metadata?.refundStatus === 'COMPLETED' && !refOriginalIds.has(String(t.transactionId));
    if (refundedViaResolve) {
      ledgerSource.push({
        ...t,
        _id: t._id,
        transactionId: `REF-${t.transactionId}`,
        amount: Math.abs(toNumber(t.amount)),
        status: 'REFUNDED',
        metadata: {
          ...(t.metadata || {}),
          originalTxn: t.transactionId,
          note: 'Auto-refund for failed transaction',
        },
        createdAt: new Date(new Date(t.createdAt).getTime() + 1),
      });
    }
  }
  ledgerSource.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  return ledgerSource;
};

/**
 * One user's Utility (main) and Trade (aeps) balance right after each of their
 * rows since `since`, keyed by transactionId, anchored backward to the live
 * wallets exactly as the statement does.
 */
export const balancesAfter = async (userId, since) => {
  const [mainWallet, aepsWallet, source] = await Promise.all([
    MainWallet.findOne({ userId }).lean(),
    AepsWallet.findOne({ userId }).lean(),
    ledgerSourceFor(userId, since),
  ]);
  let main = round2(mainWallet?.balance || 0);
  let aeps = round2(aepsWallet?.balance || 0);
  const out = new Map();
  for (let i = source.length - 1; i >= 0; i -= 1) {
    const tx = source[i];
    const delta = getWalletDeltas(tx);
    // Commission only where the wallet move carries it: the move differs without it.
    const bare = getWalletDeltas({ ...tx, commissions: { retailerEarned: 0, retailerTds: 0 } });
    const carries = bare.main !== delta.main || bare.aeps !== delta.aeps;
    const { gross, tds } = carries ? getCommissionSplit(tx) : { gross: 0, tds: 0 };
    out.set(String(tx.transactionId), {
      main,
      aeps,
      delta: { main: round2(delta.main), aeps: round2(delta.aeps) },
      commission: gross,
      tds,
    });
    main = round2(main - delta.main);
    aeps = round2(aeps - delta.aeps);
  }
  return out;
};

export const getWalletLedger = async (req, res) => {
  try {
    const userId = req.user.id;
    const { startDate, endDate, limit, wallet, page, search, type: direction } = req.query;

    const walletFilter = String(wallet || 'all').toUpperCase();
    // ?provider=paysprint: the same statement over PaySprint's pair (main =
    // PaySprint Main, aeps = PaySprint AEPS in the rows).
    const paysprint = req.query.provider === 'paysprint' && usesAepsProvider(req.user, 'paysprint');

    const mainWallet = await (paysprint ? PaysprintMainWallet : MainWallet).findOne({ userId });
    const aepsWallet = await (paysprint ? PaysprintAepsWallet : AepsWallet).findOne({ userId });
    const currentMain = round2(mainWallet?.balance || 0);
    const currentAeps = round2(aepsWallet?.balance || 0);
    const currentCombined = round2(currentMain + currentAeps);

    const ledgerSource = await ledgerSourceFor(userId, undefined, paysprint ? 'paysprint' : undefined);

    // Per-wallet deltas. The running balance is anchored BACKWARD to the
    // actual wallet documents, so the final CLOSING always equals the live
    // wallet balance (the "header" balance). This stays exact even when
    // wallet money moved outside the money-moving transaction set (e.g. a
    // failed AEPS settlement that was locked and later refunded).
    const deltas = ledgerSource.map((tx) => ({ tx, delta: getWalletDeltas(tx) }));

    const totalMain = deltas.reduce((s, d) => s + d.delta.main, 0);
    const totalAeps = deltas.reduce((s, d) => s + d.delta.aeps, 0);

    // Cumulative sums so each row's backward-anchored balance is O(1).
    let cumMain = 0,
      cumAeps = 0;
    const cum = deltas.map((d) => {
      cumMain += d.delta.main;
      cumAeps += d.delta.aeps;
      return { main: cumMain, aeps: cumAeps };
    });

    const rows = deltas.map(({ tx, delta }, i) => {
      const closingMain = round2(currentMain - (totalMain - cum[i].main));
      const openingMain = round2(closingMain - delta.main);
      const closingAeps = round2(currentAeps - (totalAeps - cum[i].aeps));
      const openingAeps = round2(closingAeps - delta.aeps);

      const { gross, tds, net } = getCommissionSplit(tx);
      const isDailyAuth = tx.type === 'DAILY_AUTH_CHARGE';
      const isRefundRow = isRefundTxnId(tx.transactionId);
      // Commission is never shown on refund rows (refunds credit the amount only).
      // Recharge and BBPS commission is settled in resolveTransaction and is
      // stored on the same transaction under commissions.retailerEarned.
      const hasCommission =
        gross > 0 &&
        [
          'AEPS_WITHDRAWAL',
          'UPI_CASH_WITHDRAWAL',
          'AEPS_DEPOSIT',
          'RECHARGE',
          'BILL_PAYMENT',
          ...PAN_ESEVA_TYPES,
        ].includes(tx.type) &&
        !isRefundRow;

      // TDS (2%) is deducted ONLY from commission-paying transactions, never
      // from the principal. The daily 2FA auth charge is shown under GST (₹1).
      const tdsShown = hasCommission ? tds : 0;
      // Daily 2FA auth charge of ₹1 is shown as GST; commission GST is zero.
      const gstShown = isDailyAuth ? round2(toNumber(tx.amount)) : 0;

      const type =
        delta.main + delta.aeps > 0 ? 'credit' : delta.main + delta.aeps < 0 ? 'debit' : 'transfer';
      const txntype = isRefundRow
        ? 'Refund'
        : TXNTYPE_LABELS[tx.type] || String(tx.type || '').replace(/_/g, ' ');

      return {
        SNO: String(tx.transactionId || tx._id || ''),
        UTR: String(tx.transactionId || tx._id || ''),
        USERNAME: req.user.retailerId || req.user.distributorId || '',
        WALLET: getWalletLabel(tx),
        OPENING: openingMain,
        AMOUNT: round2(toNumber(tx.amount)),
        COMMISSION: hasCommission ? gross : 0,
        TDS: tdsShown,
        GST: gstShown,
        CLOSING: closingMain,
        AEPS_OPENING: openingAeps,
        AEPS_CLOSING: closingAeps,
        MAIN_OPENING: openingMain,
        MAIN_CLOSING: closingMain,
        TYPE: type,
        NARRATION: getNarration(tx),
        remarks: tx.status || '',
        // Why a row failed. Gateways write the message under either key
        // (resolveTransaction/reconciliation use apiMessage, the AEPS and PAN
        // flows use gatewayMessage); the synthesized auto-refund rows carry note.
        REASON: tx.metadata?.apiMessage || tx.metadata?.gatewayMessage || tx.metadata?.note || '',
        TXNTYPE: txntype,
        // Recharge/BBPS only: the operator or biller by name ("JIO") and the
        // category ("Electric"), never the provider's numeric code.
        OPERATOR: tx.metadata?.operatorName || '',
        CATEGORY: tx.type === 'RECHARGE' || tx.type === 'BILL_PAYMENT' ? tx.metadata?.mode || '' : '',
        DATE: tx.createdAt ? new Date(tx.createdAt).toISOString() : '',
      };
    });

    // Wallet-scoped view: OPENING/CLOSING reflect only that wallet.
    let filtered = rows;
    if (walletFilter === 'AEPS') {
      filtered = filtered.filter((r) => r.AEPS_CLOSING !== r.AEPS_OPENING);
      filtered = filtered.map((r) => ({ ...r, OPENING: r.AEPS_OPENING, CLOSING: r.AEPS_CLOSING }));
    } else if (walletFilter === 'MAIN') {
      filtered = filtered.filter((r) => r.MAIN_CLOSING !== r.MAIN_OPENING);
      filtered = filtered.map((r) => ({ ...r, OPENING: r.MAIN_OPENING, CLOSING: r.MAIN_CLOSING }));
    } else {
      // All-wallets view: show the balance of the wallet each row actually
      // affects. Main-wallet rows (2FA, ITR, PAN, recharge, DMT, payouts…)
      // show the MAIN balance; AEPS rows show the AEPS balance. This makes
      // it obvious that e.g. the ₹1 daily 2FA charge comes OUT of Main.
      filtered = filtered.map((r) => {
        const isAepsRow = /Trade|PaySprint AEPS$/.test(r.WALLET);
        return {
          ...r,
          OPENING: isAepsRow ? r.AEPS_OPENING : r.MAIN_OPENING,
          CLOSING: isAepsRow ? r.AEPS_CLOSING : r.MAIN_CLOSING,
        };
      });
    }

    // Apply date window (balances already account for full history).
    if (startDate && endDate) {
      const start = new Date(startDate).getTime();
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      const endMs = end.getTime();
      filtered = filtered.filter((r) => {
        const d = new Date(r.DATE).getTime();
        return d >= start && d <= endMs;
      });
    }

    // Newest first for display.
    filtered = filtered.sort((a, b) => (a.DATE < b.DATE ? 1 : a.DATE > b.DATE ? -1 : 0));

    // Paged mode (the app's ledger report): the balances above need the whole
    // history, but the phone only needs one page of rows plus the totals of
    // everything that matched. Without `page` the answer is unchanged.
    if (page !== undefined) {
      const term = String(search || '').trim().toLowerCase().slice(0, 64);
      const wantedType = String(direction || '').toLowerCase();
      if (['credit', 'debit'].includes(wantedType)) filtered = filtered.filter((r) => r.TYPE === wantedType);
      if (term) {
        filtered = filtered.filter((r) =>
          [r.UTR, r.TXNTYPE, r.WALLET, r.NARRATION, r.remarks, r.REASON, r.OPERATOR]
            .join(' ')
            .toLowerCase()
            .includes(term)
        );
      }
      const pageSize = Math.min(Math.max(Number(limit) || 30, 1), 100);
      const pageNo = Math.max(Number(page) || 1, 1);
      const sum = (key) => round2(filtered.reduce((acc, r) => acc + toNumber(r[key]), 0));
      const net = round2(
        filtered.reduce(
          // Same sign rule as the app's ledgerAmount: only debits subtract.
          (acc, r) => acc + (r.TYPE === 'debit' ? -toNumber(r.AMOUNT) : toNumber(r.AMOUNT)),
          0
        )
      );
      return res.status(200).json({
        success: true,
        currentCombined,
        currentMain,
        currentAeps,
        wallet: walletFilter === 'AEPS' ? 'Trade' : walletFilter === 'MAIN' ? 'Utility' : 'All',
        total: filtered.length,
        page: pageNo,
        hasMore: pageNo * pageSize < filtered.length,
        summary: { net, commission: sum('COMMISSION'), tds: sum('TDS'), gst: sum('GST') },
        data: filtered.slice((pageNo - 1) * pageSize, pageNo * pageSize),
      });
    }

    if (limit) {
      filtered = filtered.slice(0, Number(limit) || filtered.length);
    }

    return res.status(200).json({
      success: true,
      currentCombined,
      currentMain,
      currentAeps,
      wallet: walletFilter === 'AEPS' ? 'Trade' : walletFilter === 'MAIN' ? 'Utility' : 'All',
      total: filtered.length,
      data: filtered,
    });
  } catch (error) {
    console.error('Wallet ledger error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};
