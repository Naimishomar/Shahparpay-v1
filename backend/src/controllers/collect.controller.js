import {
  icchhamatiPost,
  isOk,
  normaliseStatus,
  providerMessage,
} from '../utils/icchhamati.util.js';
import mongoose from 'mongoose';
import Transaction from '../models/transaction.model.js';
import { logActivity } from '../utils/activity.js';
import MainWallet from '../models/mainWallet.model.js';
import Retailer from '../models/users/retailer.model.js';

/**
 * Payment links a retailer sent a customer before Fund Request became bank
 * deposits only. No new link is created; the ones already out still settle:
 * the customer's return, the retailer's Check, and the reconciliation cron
 * credit the Utility (Main) wallet once the gateway confirms.
 */

/**
 * Asks the gateway whether the customer paid, and credits the retailer if so.
 *
 * Idempotent: the transaction is claimed out of PENDING before the wallet is
 * touched, so a customer refreshing the callback page, the retailer polling and
 * a later reconciliation cannot credit the same order twice.
 */

const returnPage = (title, text, tone) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f6f6f8;color:#18181b}
.c{max-width:360px;margin:24px;padding:32px;border-radius:20px;background:#fff;box-shadow:0 4px 24px #0001;text-align:center}
h1{font-size:20px;margin:0 0 8px;color:${tone}}p{margin:0;color:#52525b;line-height:1.5}</style></head>
<body><div class="c"><h1>${title}</h1><p>${text}</p></div></body></html>`;

/**
 * GET|POST /api/collect/return/:ref (public): where the gateway sends the
 * customer after checkout. The redirect itself proves nothing, so the order is
 * verified with the gateway here and settled once (syncCollectionTransaction
 * claims it out of PENDING), then the customer sees the result.
 */
export const paymentReturn = async (req, res) => {
  try {
    const reference = String(req.params.ref || '');
    const txn = /^PG\d{8,24}$/.test(reference)
      ? await Transaction.findOne({ transactionId: reference, type: 'PG_COLLECTION' })
      : null;
    if (!txn) return res.status(404).type('html').send(returnPage('Payment not found', 'This payment link is not valid.', '#b91c1c'));

    const { transaction } = txn.status === 'PENDING' ? await syncCollectionTransaction(txn) : { transaction: txn };
    const amount = `₹${Number(transaction.amount || 0).toLocaleString('en-IN')}`;
    if (transaction.status === 'SUCCESS') {
      return res.type('html').send(returnPage('Payment successful', `${amount} has been paid. You can close this page.`, '#047857'));
    }
    if (transaction.status === 'FAILED') {
      return res.type('html').send(returnPage('Payment failed', `The payment of ${amount} did not go through. No money was taken; if it was, the bank returns it.`, '#b91c1c'));
    }
    return res.type('html').send(returnPage('Payment processing', `Your payment of ${amount} is being confirmed. You can close this page; the shop will see it once the bank confirms.`, '#b45309'));
  } catch (error) {
    console.error('Payment return error:', error?.message);
    return res.status(500).type('html').send(returnPage('Payment processing', 'We could not confirm the payment right now. You can close this page; the shop will see it once the bank confirms.', '#b45309'));
  }
};

export const verifyOrder = async (req, res) => {
  try {
    const { transactionId, txnid } = req.body;
    const reference = transactionId || txnid;
    if (!reference) {
      return res.status(400).json({ success: false, message: 'Transaction id is required' });
    }

    // Scoped to the caller: a retailer must not be able to settle, or read,
    // someone else's order by guessing a reference.
    const txn = await Transaction.findOne({
      transactionId: reference,
      userId: req.user.id,
      type: 'PG_COLLECTION',
    });
    if (!txn) {
      return res.status(404).json({ success: false, message: 'Payment order not found' });
    }
    if (txn.status !== 'PENDING') {
      return res.status(200).json({ success: true, data: { status: txn.status } });
    }

    const { transaction, providerData } = await syncCollectionTransaction(txn);
    const status = transaction.status;

    return res.status(200).json({
      success: status === 'SUCCESS',
      message: providerMessage(
        providerData,
        status === 'SUCCESS'
          ? 'Payment received.'
          : status === 'PENDING'
            ? 'Payment not completed yet.'
            : 'Payment failed.'
      ),
      data: { status, transactionId: txn.transactionId },
    });
  } catch (error) {
    console.error('Verify Payment Error:', error?.response?.data || error?.message);
    return res.status(500).json({ success: false, message: 'Failed to verify payment' });
  }
};

/**
 * Refreshes one collection against Icchhamati and settles it exactly once.
 *
 * Keeping this operation server-side means the frontend never trusts a
 * customer's redirect or self-reported payment result.
 */
export const syncCollectionTransaction = async (txn) => {
  if (txn.status !== 'PENDING') return { transaction: txn, providerData: null };

  // /api/pg/verify takes the reference_id sent to /api/pg/request: our own id.
  const providerData = await icchhamatiPost('/api/pg/verify', { txnid: txn.transactionId });
  // Only the payment's own status counts. The envelope's status 1 means "fetched",
  // not "paid", and a word the gateway has not used before must not fail an
  // order the customer may still pay: both stay PENDING.
  const inner = String(providerData?.data?.status ?? '').trim().toUpperCase();
  const FAILED_WORDS = ['FAILED', 'FAILURE', 'CANCELLED', 'CANCELED', 'DECLINED', 'REJECTED', 'EXPIRED'];
  let status = !isOk(providerData) || !inner
    ? 'PENDING'
    : FAILED_WORDS.includes(inner) ? 'FAILED' : normaliseStatus(inner) === 'SUCCESS' ? 'SUCCESS' : 'PENDING';
  // A paid amount that differs from the order is not credited; it waits for an admin.
  const paid = Number(providerData?.data?.amount);
  if (status === 'SUCCESS' && Number.isFinite(paid) && paid > 0 && paid !== Number(txn.amount)) {
    console.error(`Collection ${txn.transactionId}: gateway says ${paid} paid for an order of ${txn.amount}; not credited.`);
    status = 'PENDING';
  }

  // An unpaid or still-open order is not a failure: the customer may pay in a
  // minute. Only a definite answer moves it out of PENDING — except a link the
  // gateway itself still calls unpaid a week on, which is closed as expired.
  // Never on a non-answer, and never on a paid amount that is waiting for an admin.
  const LINK_EXPIRES_MS = 7 * 24 * 60 * 60 * 1000;
  const expired = status === 'PENDING' && isOk(providerData) && inner === 'PENDING'
    && Date.now() - new Date(txn.createdAt) > LINK_EXPIRES_MS;
  if (status === 'PENDING' && !expired) return { transaction: txn, providerData };
  if (expired) status = 'FAILED';

  const claimed = await Transaction.findOneAndUpdate(
    { _id: txn._id, status: 'PENDING' },
    {
      $set: {
        status,
        'metadata.gatewayStatus': providerData?.data?.status ?? providerData?.status ?? null,
        'metadata.verifyResponse': providerData,
        'metadata.lastStatusCheckedAt': new Date(),
        ...(expired ? { 'metadata.gatewayMessage': 'Link expired unpaid' } : {}),
      },
    },
    { new: true }
  );

  if (claimed && status === 'SUCCESS') {
    // The gateway receives the payment under the platform's Icchhamati merchant
    // account; after the provider confirms success, credit the retailer's Main (Utility) wallet, where Icchhamati credits PG and VPA collections too.
    await MainWallet.findOneAndUpdate(
      { userId: claimed.userId },
      {
        $inc: { balance: Number(claimed.amount) },
        $setOnInsert: { userModel: 'Retailer' },
      },
      { upsert: true, setDefaultsOnInsert: true }
    );
  }

  return { transaction: claimed || (await Transaction.findById(txn._id)), providerData };
};

export const getCollectionHistory = async (req, res) => {
  try {
    const history = await Transaction.find({ userId: req.user.id, type: 'PG_COLLECTION' })
      .sort({ createdAt: -1 })
      .limit(100);

    // Read only: a pending link is checked with the gateway when the retailer
    // presses Check on it (POST /verify), never all at once on load.
    return res.status(200).json({ success: true, data: history });
  } catch (error) {
    console.error('Collection History Error:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch collections' });
  }
};

// --- Counter QR -------------------------------------------------------------
//
// Icchhamati issues a virtual account QR; a customer's payment into it settles
// into the platform's Icchhamati wallet, less their service charge, and
// arrives as a `vpa_transaction` callback. The retailer is credited that net
// amount in their QR wallet, which they move to Main themselves.

const qrView = (qr) => ({
  virtualAccountId: qr.virtualAccountId,
  upiHandle: qr.upiHandle || null,
  qrImage: qr.qrImage || null,
  // QRs saved before the PDF was kept: the provider names it after the image.
  qrPdf: qr.qrPdf || (qr.qrImage?.endsWith('.png') ? qr.qrImage.replace(/\.png$/, '.pdf') : null),
  name: qr.name || null,
  generatedAt: qr.generatedAt || null,
});

/** GET /qr — the retailer's QR, if one was generated. */
export const getQr = async (req, res) => {
  try {
    const retailer = await Retailer.findById(req.user.id).select('collectionQr');
    const qr = retailer?.collectionQr;
    return res.status(200).json({ success: true, data: qr?.virtualAccountId ? qrView(qr) : null });
  } catch (error) {
    console.error('Get QR Error:', error?.message);
    return res.status(500).json({ success: false, message: 'Failed to load the QR code' });
  }
};

/** POST /qr — generates the retailer's standing UPI QR via /api/v2/generate-qr. */
export const generateQr = async (req, res) => {
  try {
    // The callback finds a payment's owner on the Retailer collection, so only
    // a retailer can own a QR: anyone else's would collect money nobody is credited.
    if (req.user.role !== 'retailer') {
      return res.status(403).json({ success: false, message: 'A collection QR can only be generated for a retailer account.' });
    }
    const name = String(req.body?.name ?? '').trim();
    const accountNumber = String(req.body?.account_number ?? '').replace(/\D/g, '');
    const ifsc = String(req.body?.account_ifsc ?? '').trim().toUpperCase();
    if (!name || !accountNumber || !ifsc) {
      return res.status(400).json({ success: false, message: 'Account holder name, account number and IFSC are required' });
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
      return res.status(400).json({ success: false, message: 'Enter a valid IFSC code' });
    }

    const data = await icchhamatiPost('/api/v2/generate-qr', { name, account_number: accountNumber, account_ifsc: ifsc });
    if (!isOk(data)) {
      return res.status(400).json({ success: false, message: providerMessage(data, 'Could not generate the QR code.') });
    }
    const qr = data.data || {};
    const virtualAccountId = String(qr.virtual_account_id ?? '').trim();
    // Without a virtual account id no payment could ever be matched to this retailer.
    if (!virtualAccountId) {
      console.error('Generate QR: provider returned no virtual account id', JSON.stringify(data));
      return res.status(502).json({ success: false, message: 'The provider did not return a usable QR. Please try again.' });
    }
    // A virtual account already mapped to another retailer would pay them for
    // this retailer's customers, so it is never handed out twice.
    const taken = await Retailer.exists({ _id: { $ne: req.user.id }, 'collectionQr.virtualAccountId': virtualAccountId });
    if (taken) {
      console.error(`Generate QR: virtual account ${virtualAccountId} already belongs to another retailer`);
      return res.status(409).json({ success: false, message: 'The provider returned a QR that is already in use. Please contact support.' });
    }

    const collectionQr = {
      virtualAccountId,
      upiHandle: qr.virtual_upi_handle || null,
      virtualAccountNumber: qr.virtual_account_number || null,
      qrImage: qr.qrcode_image || null,
      qrPdf: qr.qrcode_pdf || null,
      name,
      accountNumber,
      ifsc,
      generatedAt: new Date(),
      settlement: 'ICCHHAMATI_MAIN_WALLET',
    };
    await Retailer.updateOne({ _id: req.user.id }, { $set: { collectionQr } });
    return res.status(200).json({
      success: true,
      message: providerMessage(data, 'QR code generated.'),
      data: qrView(collectionQr),
    });
  } catch (error) {
    console.error('Generate QR Error:', error?.response?.data || error?.message);
    return res.status(502).json({ success: false, message: 'Failed to generate the QR code' });
  }
};

const money = (value) => Math.round(Number(value) * 100) / 100;

/**
 * A QR callback that credits nobody still leaves a row in the admin activity
 * log, so a callback that arrived can be told from one that never did.
 */
const logUncredited = (req, reason, data, ownerId) =>
  logActivity({
    req,
    action: 'qr.callback.uncredited',
    target: ownerId ? { _id: ownerId, role: 'retailer' } : undefined,
    summary: `QR payment ${data.txn_id ?? data.utr ?? '?'} of ₹${data.amount ?? '?'} not credited: ${reason}`,
    meta: {
      reason,
      virtualAccountId: data.vpa_account_id ?? data.vpa_id ?? null,
      txnId: data.txn_id ?? null,
      utr: data.utr ?? null,
      amount: data.amount ?? null,
      charge: data.service_charge_with_gst ?? null,
      status: data.status ?? null,
    },
  });

/**
 * A `vpa_transaction` callback: credits the QR's owner, once per provider
 * transaction, with what actually reached the platform's wallet (amount less
 * service_charge_with_gst). Reached through the shared Icchhamati callback,
 * which has already checked the mid/mkey headers.
 */
export const collectionWebhook = async (req, res) => {
  try {
    const body = req.body || {};
    const data = body.data || {};
    const status = normaliseStatus(data.status ?? body.status);
    const accountIds = [...new Set([data.vpa_account_id, data.vpa_id]
      .map((value) => String(value ?? '').trim()).filter(Boolean))];
    const providerTxnId = String(data.txn_id ?? data.utr ?? '').trim();
    const amount = money(data.amount);
    const charge = money(data.service_charge_with_gst) || 0;
    const credit = money(amount - charge);

    if (!accountIds.length || !providerTxnId || !(amount > 0)) {
      logUncredited(req, 'incomplete notification', data);
      return res.status(400).json({ success: false, message: 'Incomplete QR payment notification' });
    }
    // Well-formed but not money: acknowledged so Icchhamati stops retrying.
    if (status !== 'SUCCESS') {
      console.warn(`[QR Webhook] ${providerTxnId} reported ${data.status}; nothing credited.`);
      logUncredited(req, `status ${data.status}`, data);
      return res.status(200).json({ status: 1, message: 'Success', credited: false });
    }

    // generate-qr answers with three ids for one QR; which of them the callback
    // carries in vpa_account_id is not documented, so any of the three matches.
    const owners = await Retailer.find({
      $or: ['virtualAccountId', 'upiHandle', 'virtualAccountNumber']
        .map((field) => ({ [`collectionQr.${field}`]: { $in: accountIds } })),
    }).select('_id').limit(2);
    if (owners.length !== 1) {
      console.error(`[QR Webhook] ${providerTxnId}: virtual account ${accountIds.join('/')} has ${owners.length ? 'several owners' : 'no owner'}; nothing credited.`);
      logUncredited(req, owners.length ? 'several retailers own this QR' : 'no retailer owns this QR', data);
      return res.status(owners.length ? 409 : 404).json({ success: false, message: 'QR virtual account is not mapped to exactly one retailer' });
    }
    if (!(credit > 0)) {
      console.error(`[QR Webhook] ${providerTxnId}: charge ${charge} leaves nothing to credit on ${amount}.`);
      logUncredited(req, `charge ₹${charge} is not less than amount ₹${amount}`, data, owners[0]._id);
      return res.status(200).json({ status: 1, message: 'Success', credited: false });
    }
    const userId = owners[0]._id;

    // Inserted once per provider transaction: a retried callback finds the row
    // already there (the update returns it) and credits nothing. Row and credit
    // commit together: a crash between them would otherwise leave a row that
    // blocks every retry with the money never credited.
    const transactionId = `QR_${providerTxnId}`;
    let existing;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        existing = await Transaction.findOneAndUpdate(
          { transactionId },
          {
            $setOnInsert: {
              transactionId,
              userId,
              type: 'PG_COLLECTION',
              amount: credit,
              status: 'SUCCESS',
              commissions: { chargeDeducted: charge },
              metadata: {
                provider: 'ICCHHAMATI',
                collectionChannel: 'QR',
                virtualAccountId: accountIds[0],
                providerTxnId,
                grossAmount: amount,
                utr: data.utr || null,
                paymentMode: data.payment_mode || null,
                remitterName: data.remitter_full_name || null,
                walletType: 'MAIN',
              },
            },
          },
          { upsert: true, new: false, setDefaultsOnInsert: true, session }
        );
        // Straight into the Utility (MAIN) wallet, where Icchhamati itself credits
        // VPA payments. There is no separate QR wallet on Icchhamati.
        if (!existing) {
          await MainWallet.findOneAndUpdate(
            { userId },
            { $inc: { balance: credit }, $setOnInsert: { userModel: 'Retailer' } },
            { upsert: true, setDefaultsOnInsert: true, session }
          );
        }
      });
    } finally {
      await session.endSession();
    }
    // `status: 1` is Icchhamati's documented acknowledgement; anything else is retried.
    return res.status(200).json({ status: 1, message: 'Success', transactionId, credited: !existing });
  } catch (error) {
    console.error('QR Webhook Error:', error?.message);
    return res.status(500).json({ success: false, message: 'QR payment reconciliation failed' });
  }
};
