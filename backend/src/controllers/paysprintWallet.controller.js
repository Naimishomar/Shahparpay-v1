import axios from 'axios';
import FormData from 'form-data';
import mongoose from 'mongoose';
import BankAccount from '../models/bankAccount.model.js';
import AepsWallet from '../models/aepsWallet.model.js';
import Transaction from '../models/transaction.model.js';
import Retailer from '../models/users/retailer.model.js';
import { PaysprintAepsWallet, PaysprintMainWallet } from '../models/paysprintWallet.model.js';
import { checkWalletPin } from '../utils/walletPin.js';
import { lockFundsForTransaction, resolveTransaction, formatAmount } from '../utils/wallet.util.js';
import { generatePaySprintToken, transferAepsToMainWalletApi } from '../utils/paysprint.util.js';
import {
  paysprintBaseUrl,
  paysprintHeaders,
  getBankId,
  classifyPayoutResponse,
  reconcilePaysprintPayout,
} from '../utils/paysprintPayout.js';

/**
 * A retailer's PaySprint wallets: balances, the PaySprint AEPS -> PaySprint
 * Main transfer, and settlement of the PaySprint AEPS wallet over PaySprint
 * payout. Mounted at /api/aeps/paysprint-wallet behind requirePaysprintRetailer.
 * Nothing here touches the Icchhamati Utility / Trade wallets.
 */

const PS_META = { provider: 'paysprint' };

const merchantCodeOf = (req) => req.user.retailerId || String(req.user.id);

/** Creates both PaySprint wallets if missing; safe to call repeatedly. */
export const ensurePaysprintWallets = async (userId) => {
  const opts = { upsert: true, new: true, setDefaultsOnInsert: true };
  const [aeps, main] = await Promise.all([
    PaysprintAepsWallet.findOneAndUpdate({ userId }, { $setOnInsert: { userModel: 'Retailer' } }, opts),
    PaysprintMainWallet.findOneAndUpdate({ userId }, { $setOnInsert: { userModel: 'Retailer' } }, opts),
  ]);
  return { aeps, main };
};

const retailerOnly = (req, res) => {
  if (req.user.role === 'retailer') return false;
  res.status(403).json({ success: false, message: 'Only retailers have PaySprint wallets.' });
  return true;
};

/** GET /balance */
export const getPaysprintBalances = async (req, res) => {
  try {
    if (retailerOnly(req, res)) return;
    const { aeps, main } = await ensurePaysprintWallets(req.user.id);
    return res.status(200).json({ success: true, data: { aepsBalance: aeps.balance, mainBalance: main.balance } });
  } catch (error) {
    console.error('PaySprint balance error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

// --- PaySprint AEPS -> PaySprint Main transfer -----------------------------

/**
 * POST /transfer { amount, pin }
 * The only way the PaySprint Main wallet is filled. The AEPS side is held
 * (PROCESSING) before PaySprint is asked, so the same rupee can never move
 * twice; a refusal puts it back, an unclear answer stays held for an admin
 * (PaySprint offers no status check for this transfer).
 */
export const transferAepsToMain = async (req, res) => {
  try {
    const userId = req.user.id;
    const amount = formatAmount(Number(req.body?.amount));
    if (!(amount > 0) || amount > 200000) return res.status(400).json({ success: false, message: 'Enter a valid amount.' });
    if (!req.body?.pin) return res.status(400).json({ success: false, message: 'Transaction PIN is required.' });

    const pinError = await checkWalletPin(await AepsWallet.findOne({ userId }), req.body.pin);
    if (pinError) return res.status(pinError.status).json({ success: false, message: pinError.message });

    await ensurePaysprintWallets(userId);
    const transactionId = `PSW${Date.now()}${Math.floor(Math.random() * 1000)}`;
    let txn;
    try {
      txn = await lockFundsForTransaction(userId, 'PS_AEPS', -amount, {
        transactionId,
        userId,
        type: 'AEPSTOMAIN',
        amount,
        metadata: { ...PS_META, note: 'PaySprint AEPS → PaySprint Main' },
      });
    } catch {
      return res.status(400).json({ success: false, message: 'Insufficient PaySprint AEPS wallet balance.' });
    }

    const result = await transferAepsToMainWalletApi(merchantCodeOf(req), amount, transactionId);

    if (result.status === 'SUCCESS') {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          // The claim is the idempotency guard: only one request credits Main.
          const claimed = await Transaction.findOneAndUpdate(
            { _id: txn._id, status: 'PROCESSING' },
            { $set: { status: 'SUCCESS', 'metadata.apiMessage': result.message } },
            { session }
          );
          if (claimed) {
            await PaysprintMainWallet.findOneAndUpdate({ userId }, { $inc: { balance: amount } }, { upsert: true, session });
          }
        });
      } finally {
        await session.endSession();
      }
      return res.status(200).json({ success: true, message: 'Moved to your PaySprint Main Wallet.', transactionId });
    }

    if (result.status === 'FAILED') {
      await resolveTransaction(transactionId, 'FAILED', result.message, 'PS_AEPS');
      return res.status(400).json({ success: false, message: result.message, transactionId });
    }

    await Transaction.updateOne({ _id: txn._id }, { $set: { 'metadata.apiMessage': result.message } });
    return res.status(202).json({
      success: false,
      pending: true,
      transactionId,
      message: 'PaySprint has not confirmed the transfer yet. The amount is on hold; support will confirm it.',
    });
  } catch (error) {
    console.error('PaySprint wallet transfer error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

// --- Settlement banks (PaySprint payout beneficiaries) ---------------------

const ownBank = (req, id) =>
  mongoose.isValidObjectId(id) ? BankAccount.findOne({ _id: id, userId: req.user.id, deleted: { $ne: true } }) : null;

/** GET /banks — the retailer's saved PaySprint payout accounts. */
export const getBanks = async (req, res) => {
  try {
    const banks = await BankAccount.find({ userId: req.user.id, deleted: { $ne: true } }).sort({ createdAt: -1 });
    return res.status(200).json({ success: true, data: banks });
  } catch (error) {
    console.error('PaySprint banks error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/** GET /banks/sync — pulls the accounts PaySprint holds for this merchant into BankAccount. */
export const syncBanks = async (req, res) => {
  try {
    const { data } = await axios.post(
      `${paysprintBaseUrl()}/service/payout/payout/list`,
      { merchantid: merchantCodeOf(req) },
      { headers: paysprintHeaders(), validateStatus: () => true, timeout: 20000 }
    );
    // response_code 0 = no accounts for the merchant: an empty list, not an error.
    const accounts = data && data.status !== false && Array.isArray(data.data) ? data.data : [];
    const synced = [];
    for (const acct of accounts) {
      if (!acct?.account) continue;
      const existing = await BankAccount.findOne({ userId: req.user.id, accountNumber: String(acct.account) });
      // PaySprint has no delete API, so a bank the retailer removed is only hidden here.
      if (existing?.deleted) continue;
      const verified = String(acct.verified) === '1' || String(acct.status) === '1';
      synced.push(
        await BankAccount.findOneAndUpdate(
          { userId: req.user.id, accountNumber: String(acct.account) },
          {
            $set: {
              userModel: 'Retailer',
              accountHolderName: acct.name,
              ifscCode: acct.ifsc,
              bankName: acct.bankname,
              beneId: acct.beneid,
              status: verified ? 'VERIFIED' : 'PENDING',
              accountType: acct.account_type === 'RELATIVE' ? 'RELATIVE' : 'PRIMARY',
            },
          },
          { upsert: true, new: true }
        )
      );
    }
    return res.status(200).json({ success: true, synced: synced.length, data: synced });
  } catch (error) {
    console.error('PaySprint bank sync error:', error.message);
    return res.status(502).json({ success: false, message: 'Could not fetch your accounts from PaySprint.' });
  }
};

/**
 * POST /banks { accountNumber, ifscCode, bankName, accountType?, accountHolderName? }
 * PRIMARY accounts are penny-drop verified; RELATIVE ones need a document.
 */
export const addBank = async (req, res) => {
  try {
    const { accountNumber, ifscCode, bankName } = req.body || {};
    if (!accountNumber || !ifscCode || !bankName) {
      return res.status(400).json({ success: false, message: 'Account number, IFSC and bank name are required.' });
    }
    const retailer = await Retailer.findById(req.user.id).select('name firstName lastName');
    const kycName = `${retailer?.firstName || ''} ${retailer?.lastName || ''}`.trim() || retailer?.name || '';
    const name = String(req.body.accountHolderName || '').trim() || kycName;
    const accountType = req.body.accountType === 'RELATIVE' ? 'RELATIVE' : 'PRIMARY';

    const { data: resData } = await axios.post(
      `${paysprintBaseUrl()}/service/payout/payout/add`,
      {
        bankid: getBankId(bankName),
        merchant_code: merchantCodeOf(req),
        account: String(accountNumber),
        ifsc: String(ifscCode).toUpperCase(),
        name,
        account_type: accountType,
        pipe: 'bank2',
      },
      { headers: paysprintHeaders(), validateStatus: () => true, timeout: 20000 }
    );

    const beneId = resData?.bene_id || resData?.data?.beneid || resData?.data?.bene_id || null;
    if (resData?.status === false && !beneId) {
      return res.status(400).json({ success: false, message: resData?.message || 'PaySprint could not add this account.' });
    }
    const code = resData?.response_code;
    const needsDocument = code === 2 || code === 0 || resData?.acc_status === 0;
    const alreadyAdded = code === 4 || /already added/i.test(resData?.message || '');

    const bank = await BankAccount.findOneAndUpdate(
      { userId: req.user.id, accountNumber: String(accountNumber) },
      {
        userModel: 'Retailer',
        accountHolderName: name,
        ifscCode: String(ifscCode).toUpperCase(),
        bankName,
        beneId: beneId || undefined,
        accountType,
        status: needsDocument ? 'PENDING' : 'VERIFIED',
        documentRequired: needsDocument,
        deleted: false,
      },
      { upsert: true, new: true, runValidators: true }
    );
    return res.status(alreadyAdded ? 200 : 201).json({
      success: true,
      needsDocument,
      data: bank,
      message: alreadyAdded
        ? 'Account already added.'
        : needsDocument
          ? 'Account saved. Upload a supporting document to activate it.'
          : 'Bank account added.',
    });
  } catch (error) {
    console.error('PaySprint add bank error:', error.message);
    return res.status(502).json({ success: false, message: error.message || 'Could not add the account at PaySprint.' });
  }
};

/** DELETE /banks/:id — hidden locally; PaySprint has no delete API. */
export const deleteBank = async (req, res) => {
  try {
    const bank = await ownBank(req, req.params.id);
    if (!bank) return res.status(404).json({ success: false, message: 'Bank account not found.' });
    bank.deleted = true;
    await bank.save();
    return res.status(200).json({ success: true, message: 'Bank account removed.' });
  } catch (error) {
    console.error('PaySprint delete bank error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/** GET /banks/:id/status — 0 deactivated, 1 active, 2 document pending, 3 document under review. */
export const getBankStatus = async (req, res) => {
  try {
    const bank = await ownBank(req, req.params.id);
    if (!bank) return res.status(404).json({ success: false, message: 'Bank account not found.' });
    if (!bank.beneId) return res.status(400).json({ success: false, message: 'Sync or re-add this account first.' });

    const { data: resData } = await axios.post(
      `${paysprintBaseUrl()}/service/payout/Payout/accountstatus`,
      { beneid: bank.beneId, merchantid: merchantCodeOf(req) },
      { headers: paysprintHeaders(), validateStatus: () => true, timeout: 20000 }
    );
    const accountStatus = Number(resData?.accountstatus ?? resData?.data?.accountstatus ?? resData?.account_status ?? resData?.data?.account_status);
    if (resData?.status === false || Number.isNaN(accountStatus)) {
      return res.status(400).json({ success: false, message: resData?.message || 'Could not read the account status.' });
    }
    const status = { 1: 'VERIFIED', 2: 'PENDING', 3: 'PENDING', 0: 'REJECTED' }[accountStatus] || bank.status;
    await BankAccount.updateOne({ _id: bank._id }, { $set: { status, payoutAccountStatus: accountStatus } });
    const message = {
      0: 'Account is deactivated',
      1: 'Account is activated',
      2: 'Document upload pending',
      3: 'Document verification pending at PaySprint',
    }[accountStatus] || resData?.message || 'Account status';
    return res.status(200).json({ success: true, accountStatus, message });
  } catch (error) {
    console.error('PaySprint bank status error:', error.message);
    return res.status(502).json({ success: false, message: 'Could not check the account at PaySprint.' });
  }
};

const IMAGE_TYPES = ['image/png', 'image/jpg', 'image/jpeg'];

/** POST /banks/document (multipart: bankId, doctype, passbook, panimage?, front_aadhar?, back_aadhar?) */
export const uploadBankDocument = async (req, res) => {
  try {
    const bank = await ownBank(req, req.body?.bankId);
    if (!bank) return res.status(404).json({ success: false, message: 'Bank account not found.' });
    if (!bank.beneId) return res.status(400).json({ success: false, message: 'Re-add this account first.' });

    const files = req.files || {};
    const pick = (key) => files[key]?.[0] || null;
    const passbook = pick('passbook');
    if (!passbook) return res.status(400).json({ success: false, message: 'Upload a passbook or bank statement image.' });
    const all = ['passbook', 'panimage', 'front_aadhar', 'back_aadhar'].map(pick).filter(Boolean);
    if (all.some((f) => !IMAGE_TYPES.includes(f.mimetype))) {
      return res.status(400).json({ success: false, message: 'Documents must be PNG or JPG images.' });
    }

    const form = new FormData();
    form.append('doctype', req.body.doctype === 'AADHAAR' ? 'AADHAAR' : 'PAN');
    form.append('bene_id', String(bank.beneId));
    for (const key of ['passbook', 'panimage', 'front_aadhar', 'back_aadhar']) {
      const f = pick(key);
      if (f) form.append(key, f.buffer, { filename: f.originalname, contentType: f.mimetype });
    }
    const { data: resData } = await axios.post(`${paysprintBaseUrl()}/service/payout/payout/uploaddocument`, form, {
      headers: { Token: generatePaySprintToken(), Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY, ...form.getHeaders() },
      validateStatus: () => true,
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      timeout: 60000,
    });
    if (resData?.status === false) {
      return res.status(400).json({ success: false, message: resData?.message || 'PaySprint refused the document.' });
    }
    // 1 = verified at once, 2 = sent for manual review.
    await BankAccount.updateOne(
      { _id: bank._id },
      { $set: { status: resData?.response_code === 1 ? 'VERIFIED' : 'PENDING', documentRequired: false } }
    );
    return res.status(200).json({ success: true, message: resData?.message || 'Document uploaded.' });
  } catch (error) {
    console.error('PaySprint document upload error:', error.message);
    return res.status(502).json({ success: false, message: 'Could not upload the document to PaySprint.' });
  }
};

// --- Settlement -----------------------------------------------------------

/** ₹5 + 18% GST by default, as PaySprint settlement was charged before. */
export const settlementFee = () => {
  const baseCharge = Number(process.env.AEPS_SETTLEMENT_BASE_CHARGE || 5);
  const gstRate = Number(process.env.AEPS_SETTLEMENT_GST_RATE || 18);
  const gstAmount = formatAmount((baseCharge * gstRate) / 100);
  return { baseCharge, gstRate, gstAmount, total: formatAmount(baseCharge + gstAmount) };
};

const settlementLimits = () => ({
  min: Number(process.env.PAYSPRINT_SETTLEMENT_MIN_AMOUNT || 100),
  max: Number(process.env.PAYSPRINT_SETTLEMENT_MAX_AMOUNT || 25000),
});

/** PaySprint payout only runs inside a daily IST window (09:00–21:00 by default). */
const minutesOf = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
};
export const payoutWindowOpen = (now = new Date()) => {
  const start = process.env.PAYSPRINT_SETTLEMENT_START || '09:00';
  const end = process.env.PAYSPRINT_SETTLEMENT_END || '21:00';
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  const minute = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return { open: minute >= minutesOf(start) && minute < minutesOf(end), start, end };
};

/** GET /settle/config — fee, limits and hours, for the form. */
export const getSettlementConfig = (req, res) =>
  res.status(200).json({ success: true, data: { fee: settlementFee(), limits: settlementLimits(), hours: payoutWindowOpen() } });

/**
 * POST /settle { bankId, amount, pin, mode? }
 * Pays the PaySprint AEPS wallet out to a verified PaySprint payout account.
 * amount + fee is held (PROCESSING) first; PaySprint's refusal refunds it, an
 * unclear answer stays held for the status check and the cron.
 */
export const settle = async (req, res) => {
  try {
    if (retailerOnly(req, res)) return;
    const amount = formatAmount(Number(req.body?.amount));
    const mode = String(req.body?.mode || 'IMPS').toUpperCase();
    if (!['IMPS', 'NEFT'].includes(mode)) return res.status(400).json({ success: false, message: 'Mode must be IMPS or NEFT.' });
    if (!req.body?.bankId || !(amount > 0) || !req.body?.pin) {
      return res.status(400).json({ success: false, message: 'Choose a bank, enter the amount and your PIN.' });
    }
    const { min, max } = settlementLimits();
    if (amount < min || amount > max) {
      return res.status(400).json({ success: false, message: `Settlement amount must be between ₹${min} and ₹${max}.` });
    }
    const hours = payoutWindowOpen();
    if (!hours.open) {
      return res.status(400).json({ success: false, message: `PaySprint settlement runs from ${hours.start} to ${hours.end} IST only.` });
    }

    const bank = await ownBank(req, req.body.bankId);
    if (!bank) return res.status(404).json({ success: false, message: 'Bank account not found.' });
    if (bank.status !== 'VERIFIED' || !bank.beneId) {
      return res.status(400).json({
        success: false,
        message: bank.status === 'REJECTED'
          ? 'This account is deactivated at PaySprint. Remove it and add another.'
          : 'This account is not active yet. Upload its document and check its status first.',
      });
    }

    const pinError = await checkWalletPin(await AepsWallet.findOne({ userId: req.user.id }), req.body.pin);
    if (pinError) return res.status(pinError.status).json({ success: false, message: pinError.message });

    const fee = settlementFee();
    const total = formatAmount(amount + fee.total);
    const transactionId = `PSSETTLE${Date.now()}${Math.floor(Math.random() * 1000)}`;
    try {
      await lockFundsForTransaction(req.user.id, 'PS_AEPS', -total, {
        transactionId,
        userId: req.user.id,
        type: 'AEPS_SETTLEMENT',
        amount: total,
        metadata: {
          ...PS_META,
          refid: transactionId,
          settledAmount: amount,
          bankAccount: bank.accountNumber,
          bankName: bank.bankName,
          ifsc: bank.ifscCode,
          beneficiaryName: bank.accountHolderName,
          mode,
          fee: fee.total,
          baseCharge: fee.baseCharge,
          gstAmount: fee.gstAmount,
          gstRate: fee.gstRate,
        },
      });
    } catch (error) {
      return res.status(400).json({
        success: false,
        message: `Insufficient PaySprint AEPS wallet balance (₹${amount} + ₹${fee.total} charge).`,
      });
    }

    let resData;
    try {
      ({ data: resData } = await axios.post(
        `${paysprintBaseUrl()}/service/payout/payout/dotransaction`,
        { bene_id: bank.beneId, amount: String(amount), refid: transactionId, mode, pipe: 'bank2' },
        { headers: paysprintHeaders(), validateStatus: () => true, timeout: 45000 }
      ));
    } catch (error) {
      await Transaction.updateOne({ transactionId }, { $set: { 'metadata.apiMessage': error.message, 'metadata.transportError': true } });
      return res.status(202).json({ success: false, pending: true, transactionId, message: 'Payout is being confirmed with the bank. Check its status shortly.' });
    }

    const ackno = resData?.ackno || resData?.data?.ackno || null;
    const apiMessage = resData?.message || '';
    const outcome = classifyPayoutResponse(resData, ackno);
    await Transaction.updateOne({ transactionId }, { $set: { 'metadata.ackno': ackno, 'metadata.apiMessage': apiMessage } });

    if (outcome === 'PENDING') {
      return res.status(202).json({ success: false, pending: true, transactionId, message: 'Payout is being confirmed with the bank. Check its status shortly.' });
    }
    await resolveTransaction(transactionId, outcome, apiMessage || (outcome === 'SUCCESS' ? 'Settlement successful' : 'Settlement failed'), 'PS_AEPS');
    return res.status(outcome === 'SUCCESS' ? 200 : 400).json({
      success: outcome === 'SUCCESS',
      message: apiMessage || (outcome === 'SUCCESS' ? 'Settlement successful' : 'Settlement failed; the amount is back in your PaySprint AEPS wallet.'),
      data: { transactionId, ackno },
    });
  } catch (error) {
    console.error('PaySprint settlement error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/** POST /settle/status { transactionId } */
export const settlementStatus = async (req, res) => {
  try {
    const txn = await Transaction.findOne({
      transactionId: String(req.body?.transactionId || ''),
      userId: req.user.id,
      type: 'AEPS_SETTLEMENT',
      'metadata.provider': 'paysprint',
    });
    if (!txn) return res.status(404).json({ success: false, message: 'Transaction not found.' });
    const held = txn.status === 'PENDING' || txn.status === 'PROCESSING';
    const { finalStatus, statusData } = held ? await reconcilePaysprintPayout(txn) : { finalStatus: txn.status, statusData: null };
    const txnStatus = finalStatus === 'SUCCESS' ? 1 : finalStatus === 'FAILED' ? 0 : 3;
    return res.status(200).json({
      success: true,
      txnStatus,
      message: txnStatus === 1 ? 'Transaction Successful' : txnStatus === 0 ? 'Transaction Failed and Refunded' : 'Transaction In Process',
      data: { transactionId: txn.transactionId, utr: statusData?.utr ?? txn.metadata?.utr ?? null },
    });
  } catch (error) {
    console.error('PaySprint settlement status error:', error.message);
    return res.status(502).json({ success: false, message: 'Could not ask PaySprint for the status.' });
  }
};

/** GET /history?kind=settlement|transfer — PaySprint rows only. */
export const getHistory = async (req, res) => {
  try {
    const type = req.query.kind === 'transfer' ? 'AEPSTOMAIN' : 'AEPS_SETTLEMENT';
    const data = await Transaction.find({ userId: req.user.id, type, 'metadata.provider': 'paysprint' })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('PaySprint wallet history error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};
