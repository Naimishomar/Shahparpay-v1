import Retailer from '../models/users/retailer.model.js';
import Transaction from '../models/transaction.model.js';
import { fingpayConfig, fingpayThreeWayRecon } from '../utils/fingpay.util.js';
import {
  getMatmCommission,
  getDistributorCommission,
  getApiCommission,
  setCommissions,
  settleCommissions,
} from '../utils/wallet.util.js';
import AepsWallet from '../models/aepsWallet.model.js';

const reference = () => `FPM${Date.now()}${Math.floor(1000 + Math.random() * 9000)}`;
const ownMerchant = async (req, res) => {
  const retailer = await Retailer.findById(req.user.id).select('+fingpayAeps.merchantLoginId +fingpayAeps.merchantLoginPin');
  if (!retailer) res.status(404).json({ success: false, message: 'Retailer account not found.' });
  return retailer;
};

export const getFingpayMatmConfig = async (req, res) => {
  try {
    const retailer = await ownMerchant(req, res);
    if (!retailer) return;
    const login = retailer.fingpayAeps?.merchantLoginId;
    const pin = retailer.fingpayAeps?.merchantLoginPin;
    if (!login || !pin) return res.status(409).json({ success: false, message: 'Complete Fingpay merchant activation first.' });
    const config = fingpayConfig();
    return res.status(200).json({ success: true, data: {
      merchantUserId: login,
      merchantPassword: pin,
      superMerchantId: config.superMerchantId,
      txnId: reference(),
    } });
  } catch (error) {
    console.error('Fingpay MATM config error:', error.message);
    return res.status(503).json({ success: false, message: 'Fingpay Micro ATM is not configured yet.' });
  }
};

export const getFingpayMatmHistory = async (req, res) => {
  try {
    const history = await Transaction.find({ userId: req.user.id, type: 'MATM', 'metadata.provider': 'fingpay' })
      .sort({ createdAt: -1 }).limit(50);
    return res.status(200).json({ success: true, data: history });
  } catch (error) {
    console.error('Fingpay MATM history error:', error.message);
    return res.status(500).json({ success: false, message: 'Could not load Fingpay Micro ATM history.' });
  }
};

/** Reports the device result to Fingpay's mandatory three-way recon endpoint. */
export const submitFingpayMatmResult = async (req, res) => {
  try {
    const retailer = await ownMerchant(req, res);
    if (!retailer) return;
    const data = req.body?.data;
    if (!data || typeof data !== 'object' || !data.fpTransactionId) {
      return res.status(400).json({ success: false, message: 'Fingpay Micro ATM transaction result is required.' });
    }
    const existing = await Transaction.findOne({ transactionId: String(data.fpTransactionId), type: 'MATM' });
    if (existing) {
      if (String(existing.userId) !== String(retailer._id)) return res.status(409).json({ success: false, message: 'This transaction is already recorded.' });
      return res.status(200).json({ success: existing.status === 'SUCCESS', status: existing.status, data: existing });
    }
    const amount = Number(data.transactionAmount) || 0;
    const success = String(data.errorCode) === '00' && /^success/i.test(String(data.transactionStatus || data.errorMessage || ''));
    const withdrawal = amount > 0 && !/BAL|BE|ENQ/i.test(String(data.transactionType || ''));
    const txn = await Transaction.create({
      transactionId: String(data.fpTransactionId), userId: retailer._id, type: 'MATM',
      amount: withdrawal ? amount : 0, status: 'PROCESSING',
      metadata: { provider: 'fingpay', merchantTransactionId: data.merchantTransactionId || null,
        mobile: String(req.body.mobile || '').replace(/\D/g, ''), bankRRN: data.bankRRN || null,
        bankName: data.bankName || null, cardType: data.cardType || null,
        bankBalance: Number.isFinite(Number(data.balanceAmount)) ? Number(data.balanceAmount) : null,
        gatewayMessage: data.errorMessage || null, needsReconciliation: true },
    });
    const report = await fingpayThreeWayRecon([{
      merchantTransactionId: String(data.merchantTransactionId || data.fpTransactionId),
      fingpayTransactionId: String(data.fpTransactionId),
      transactionRrn: String(data.bankRRN || ''),
      responseCode: success ? '00' : 'Failed',
      transactionDate: new Date().toLocaleDateString('en-GB').replaceAll('/', '-'),
      serviceType: withdrawal ? 'CW' : 'M',
    }]);
    const accepted = report?.apiStatus === true || String(report?.responseCode || '') === '00';
    if (!accepted) {
      return res.status(202).json({ success: false, status: 'PROCESSING', message: report?.apiStatusMessage || report?.responseMessage || 'Fingpay reconciliation is pending.', data: txn });
    }
    if (!success) {
      txn.status = 'FAILED';
      txn.metadata = { ...txn.metadata, needsReconciliation: false };
      await txn.save();
      return res.status(400).json({ success: false, status: 'FAILED', message: data.errorMessage || 'Micro ATM transaction failed.', data: txn });
    }
    if (withdrawal) {
      const session = await Transaction.startSession();
      try {
        await session.withTransaction(async () => {
          const claimed = await Transaction.findOneAndUpdate(
            { _id: txn._id, status: 'PROCESSING' }, { $set: { status: 'SUCCESS', 'metadata.needsReconciliation': false } }, { new: true, session }
          );
          if (!claimed) return;
          await AepsWallet.findOneAndUpdate({ userId: retailer._id, userModel: 'Retailer' }, { $inc: { balance: amount } }, { upsert: true, session });
          const split = await settleCommissions({ session, retailerId: retailer._id,
            retailerGross: getMatmCommission(amount), distributorGross: getDistributorCommission('MATM', amount),
            pool: getApiCommission('MATM', amount), retailerWallet: AepsWallet, distributorWallet: AepsWallet });
          setCommissions(claimed, split);
          await claimed.save({ session });
        });
      } finally { await session.endSession(); }
    } else {
      txn.status = 'SUCCESS';
      txn.metadata = { ...txn.metadata, needsReconciliation: false };
      await txn.save();
    }
    const saved = await Transaction.findById(txn._id);
    return res.status(200).json({ success: true, status: 'SUCCESS', message: data.errorMessage || 'Micro ATM transaction successful.', data: saved });
  } catch (error) {
    console.error('Fingpay MATM reconciliation error:', error.message);
    return res.status(202).json({ success: false, status: 'PROCESSING', message: 'Fingpay has not confirmed reconciliation yet. Do not retry this transaction.' });
  }
};
