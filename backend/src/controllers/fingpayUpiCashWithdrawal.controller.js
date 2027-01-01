import crypto from 'crypto';
import Retailer from '../models/users/retailer.model.js';
import Transaction from '../models/transaction.model.js';
import { fingpayConfig, fingpayPost, fingpaySucceeded, fingpayMessage, fingpayUpiThreeWayRecon } from '../utils/fingpay.util.js';
import { creditTradeInflow } from '../utils/upiCashWithdrawal.js';
import { getUpiCashWithdrawalCommission } from '../utils/wallet.util.js';

const ownMerchant = async (req) => Retailer.findById(req.user.id)
  .select('+fingpayAeps.merchantLoginId +fingpayAeps.merchantLoginPin');
const ref = () => `SP${Date.now()}${crypto.randomInt(1000, 10000)}`;
const digits = (v) => String(v ?? '').replace(/\D/g, '');
const view = (t) => ({ transactionId: t.transactionId, amount: t.amount, status: t.status,
  customerMobile: t.metadata?.mobile, bankRRN: t.metadata?.bankRRN,
  payerName: t.metadata?.payerName, message: t.metadata?.gatewayMessage, createdAt: t.createdAt });

export const initiateFingpayUpiCashWithdrawal = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const amount = Number(req.body?.amount);
    const mobile = digits(req.body?.customerMobile);
    const latitude = Number(req.body?.latitude);
    const longitude = Number(req.body?.longitude);
    if (!Number.isInteger(amount) || amount < 100 || amount > 10000 || amount % 100) {
      return res.status(400).json({ success: false, message: 'Enter an amount from ₹100 to ₹10,000 in multiples of ₹100.' });
    }
    if (!/^[6-9]\d{9}$/.test(mobile) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return res.status(400).json({ success: false, message: 'Customer mobile and current location are required.' });
    }
    const loginId = retailer.fingpayAeps?.merchantLoginId;
    const loginPin = retailer.fingpayAeps?.merchantLoginPin;
    if (!loginId || !loginPin) return res.status(409).json({ success: false, message: 'Complete Fingpay merchant activation first.' });
    const partnerRequestId = ref();
    const config = fingpayConfig();
    const response = await fingpayPost('/fpaepsservice/api/upicw/partner/initiate/payment', {
      bcLoginId: String(loginId),
      bcLoginPin: crypto.createHash('md5').update(String(loginPin)).digest('hex'),
      amount, bcLatitude: latitude, bcLongitude: longitude,
      partnerRequestId, transactionType: 'UPICW', remarks: 'UPI Cash Withdrawal',
    }, { rsaOaepMd5: true, headers: { superMerchantId: config.superMerchantId } });
    const data = response?.data || {};
    const fingpayTxnId = data.fpTxnId || data.fingpayTxnId;
    if (!fingpaySucceeded(response) || !fingpayTxnId || !data.intentLink) {
      return res.status(400).json({ success: false, message: fingpayMessage(response, 'Could not create the Fingpay UPI QR.') });
    }
    const txn = await Transaction.create({ transactionId: partnerRequestId, userId: retailer._id,
      type: 'UPI_CASH_WITHDRAWAL', amount, status: 'PENDING',
      metadata: { provider: 'fingpay', partnerRequestId, fingpayTxnId, mobile,
        qrImage: data.intentLink, vpa: data.vpa || null, needsReconciliation: true } });
    return res.status(200).json({ success: true, message: 'Ask the customer to scan the QR and pay.',
      data: { transactionId: txn.transactionId, qrImage: data.intentLink, amount, expiresIn: Number(data.qrExpiryIn || data.expiryTime) || 180 } });
  } catch (error) {
    console.error('Fingpay UPI cash withdrawal initiate error:', error.message);
    return res.status(503).json({ success: false, message: 'Could not reach Fingpay. Check the transaction report before retrying.' });
  }
};

export const checkFingpayUpiCashWithdrawal = async (req, res) => {
  try {
    const txn = await Transaction.findOne({ transactionId: String(req.body?.transactionId || ''), userId: req.user.id,
      type: 'UPI_CASH_WITHDRAWAL', 'metadata.provider': 'fingpay' });
    if (!txn) return res.status(404).json({ success: false, message: 'Transaction not found.' });
    if (['SUCCESS', 'FAILED'].includes(txn.status)) return res.status(200).json({ success: true, data: view(txn) });
    const response = await fingpayPost('/fpaepsservice/api/upicw/partner/check/status', {
      fingpayTxnId: txn.metadata.fingpayTxnId, partnerRequestId: txn.metadata.partnerRequestId,
    }, { encrypt: false });
    const data = response?.data || response || {};
    const state = String(data.txnStatus || data.status || data.responseCode || '').toUpperCase();
    if (/SUCCESS|^00$/.test(state)) {
      const paid = Number(data.payerAmount ?? data.amount ?? txn.amount);
      if (paid !== Number(txn.amount)) {
        await Transaction.updateOne({ _id: txn._id }, { $set: { status: 'PROCESSING', 'metadata.needsReconciliation': true, 'metadata.paidAmount': paid } });
        return res.status(200).json({ success: true, data: view(await Transaction.findById(txn._id)) });
      }
      const recon = await fingpayUpiThreeWayRecon({ fingpayTxnId: txn.metadata.fingpayTxnId,
        partnerRequestId: txn.metadata.partnerRequestId, transactionRrn: String(data.bankRrn || data.bankRRN || ''),
        responseCode: '00', transactionDate: new Date().toLocaleDateString('en-GB').replaceAll('/', '-'), serviceType: 'UPICW' });
      const accepted = recon?.status === true || String(recon?.responseCode || '') === '00' || String(recon?.statusCode || '') === '10000';
      if (accepted) {
        await creditTradeInflow({ transactionId: txn._id, userId: txn.userId, amount: txn.amount,
          providerRef: data.bankRrn || data.bankRRN || txn.metadata.fingpayTxnId,
          message: data.responseMessage || data.message, retailerGross: getUpiCashWithdrawalCommission(txn.amount) });
        await Transaction.updateOne({ _id: txn._id }, { $set: { 'metadata.needsReconciliation': false,
          'metadata.bankRRN': data.bankRrn || data.bankRRN || null, 'metadata.payerName': data.payerName || null } });
      }
    } else if (/FAILED|REJECT|EXPIRED|MER_4118/.test(state)) {
      await Transaction.updateOne({ _id: txn._id, status: { $in: ['PENDING', 'PROCESSING'] } },
        { $set: { status: 'FAILED', 'metadata.needsReconciliation': false, 'metadata.gatewayMessage': data.responseMessage || data.message || 'Payment failed.' } });
    }
    return res.status(200).json({ success: true, data: view(await Transaction.findById(txn._id)) });
  } catch (error) {
    console.error('Fingpay UPI cash withdrawal status error:', error.message);
    return res.status(503).json({ success: false, message: 'Could not check Fingpay payment status.' });
  }
};

export const fingpayUpiCashWithdrawalHistory = async (req, res) => {
  const rows = await Transaction.find({ userId: req.user.id, type: 'UPI_CASH_WITHDRAWAL', 'metadata.provider': 'fingpay' })
    .sort({ createdAt: -1 }).limit(50);
  return res.status(200).json({ success: true, data: rows.map(view) });
};
