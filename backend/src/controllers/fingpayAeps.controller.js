import Retailer from '../models/users/retailer.model.js';
import Transaction from '../models/transaction.model.js';
import AepsWallet from '../models/aepsWallet.model.js';
import crypto from 'crypto';
import {
  fingpayKycDone,
} from '../utils/services.js';
import {
  fingpayConfig,
  fingpayPost,
  fingpaySucceeded,
  fingpayMessage,
  fingpayTimestamp,
  fingpayThreeWayRecon,
  fingpayGet,
} from '../utils/fingpay.util.js';
import {
  applyAepsWithdrawalSuccess,
  applyAepsDepositSuccess,
  lockFundsForTransaction,
  resolveTransaction,
} from '../utils/wallet.util.js';
import { recordAepsEnquiry } from '../utils/aepsEnquiry.js';
import { creditTradeInflow } from '../utils/upiCashWithdrawal.js';

const digits = (value) => String(value ?? '').replace(/\D/g, '');
const md5 = (value) => crypto.createHash('md5').update(String(value)).digest('hex');
const reference = (prefix = 'FPA') => `${prefix}${Date.now()}${crypto.randomInt(1000, 10000)}`;
const safe = (value) => String(value ?? '').trim();
const fingpayAadhaarPayEnabled = () => String(process.env.FINGPAY_AADHAAR_PAY_ENABLED || '').toLowerCase() === 'true';
const fail = (res, operation, error) => {
  console.error(`Fingpay AEPS ${operation} error:`, error?.message || 'Provider request failed');
  return res.status(503).json({ success: false, message: `Could not complete Fingpay ${operation}. Check the provider status before retrying.` });
};

const ownMerchant = async (req) => Retailer.findById(req.user.id)
  .select('+fingpayAeps.merchantLoginId +fingpayAeps.merchantLoginPin +fingpayAeps.ekycTransactionId +fingpayAeps.ekycPrimaryKeyId +fingpayAeps.ekycEncodedTxnId +fingpayAeps.ekycOtpSentAt +fingpayAeps.ekycOtpVerifiedAt');

const setStep = async (retailer, step, fields = {}) => {
  retailer.fingpayAeps = retailer.fingpayAeps || {};
  retailer.fingpayAeps.step = step;
  retailer.fingpayAeps.stepAt = new Date();
  Object.assign(retailer.fingpayAeps, fields);
  retailer.isMerchantKycComplete = ['twofa', 'ready'].includes(step);
  if (step === 'ready' && !fields.aadhaarPayTwoFactorAt) retailer.fingpayAeps.twoFactorAt = new Date();
  await retailer.save();
};

const resetToOnboardingStep = async (retailer, targetStep) => {
  if (targetStep === 'register') {
    await setStep(retailer, 'register', {
      merchantLoginId: null,
      merchantLoginPin: null,
      ekycTransactionId: null,
      ekycPrimaryKeyId: null,
      ekycEncodedTxnId: null,
      ekycOtpSentAt: null,
      ekycOtpVerifiedAt: null,
      ekycProviderStatus: null,
      bankKycProviderStatus: null,
      twoFactorAt: null,
      aadhaarPayTwoFactorAt: null,
    });
    return;
  }
  await setStep(retailer, 'ekyc', {
    ekycOtpSentAt: null,
    ekycOtpVerifiedAt: null,
    ekycPrimaryKeyId: null,
    ekycEncodedTxnId: null,
    twoFactorAt: null,
    aadhaarPayTwoFactorAt: null,
  });
};

const recoverOnboardingFailure = async (res, retailer, response, fallbackMessage) => {
  const message = fingpayMessage(response, fallbackMessage);
  const payloadData = response?.data && typeof response.data === 'object' && !Array.isArray(response.data) ? response.data : {};
  const code = String(
    response?.statusCode ?? response?.apiStatusCode ?? field(payloadData, 'errorCode', 'responseCode', 'statusCode', 'transactionStatusCode') ?? ''
  ).trim().toUpperCase();

  if (code === 'FP100' || /already\s*completed\s*bank\s*ekyc/i.test(message)) {
    await setStep(retailer, 'twofa');
    return res.status(200).json({ success: true, message, data: { ...payloadData, step: 'twofa' } });
  }
  if (code === 'FP071' || /account\s*is\s*being\s*validated/i.test(message)) {
    return res.status(400).json({
      success: false,
      message: `${message} (Bank TID is pending; please retry after T+2 days.)`,
      data: response?.data ?? null,
    });
  }

  const needsRegister = /^(?:500[1-9]|50[1-4]\d)$/.test(code) ||
    /bank\s*verif|invalid\s*account|invalid\s*ifsc|account\s*(?:is\s*)?invalid|merchant\s*(?:not\s*(?:found|registered|exist)|invalid|deactivat|reject|block)|kyc\s*reject|re-?register/i.test(message);
  const needsEkyc = code === 'FP097' ||
    /send\s*(?:&|and)\s*validate\s*otp|otp\s*before\s*(?:giving\s*)?biometric|otp\s*expir|invalid\s*otp\s*session|ekyc\s*(?:not\s*(?:done|complete|verified)|pending|required)|complete\s*(?:bank|merchant)?\s*ekyc/i.test(message);

  if (needsRegister && !fingpayKycDone(retailer)) {
    await resetToOnboardingStep(retailer, 'register');
    return res.status(400).json({ success: false, message, data: { ...payloadData, step: 'register' } });
  }
  if (needsEkyc) {
    await resetToOnboardingStep(retailer, 'ekyc');
    return res.status(400).json({ success: false, message, data: { ...payloadData, step: 'ekyc' } });
  }
  const providerHttpStatus = Number(response?.httpStatus ?? (Number(response?.status) >= 400 ? response.status : 0));
  if (providerHttpStatus >= 400) {
    const providerDiagnostic = {
      httpStatus: providerHttpStatus,
      error: safe(response?.error || payloadData.error),
      path: safe(response?.path || payloadData.path),
      timestamp: response?.timestamp ?? payloadData.timestamp ?? null,
    };
    return res.status(providerHttpStatus >= 500 ? 502 : 400).json({
      success: false,
      message,
      data: { providerDiagnostic },
    });
  }
  const userMessage = message === fallbackMessage && code ? `${message} (Fingpay code: ${code}).` : message;
  return res.status(400).json({ success: false, message: userMessage, data: response?.data ?? null });
};

const locationOf = (body) => {
  const latitude = Number(body?.latitude);
  const longitude = Number(body?.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { latitude, longitude };
};
const istDay = (date) => date
  ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(date))
  : null;
const fingpayDailyAuthToday = (retailer, serviceType = 'AEPS') => retailer?.fingpayAeps?.step === 'ready' &&
  istDay(serviceType === 'AP' ? retailer?.fingpayAeps?.aadhaarPayTwoFactorAt : retailer?.fingpayAeps?.twoFactorAt) === istDay(new Date());

/** Convert the UIDAI RD XML into Fingpay's CaptureResponse model. */
export const fingpayCaptureResponse = (value) => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  const xml = String(value ?? '');
  if (!xml || !/<PidData\b/i.test(xml)) return null;
  const attrs = (tag) => {
    const match = xml.match(new RegExp(`<${tag}\\b([^>]*)>`, 'i')) || xml.match(new RegExp(`<${tag}\\b([^>]*)\\/>`, 'i'));
    const result = {};
    for (const item of match?.[1]?.matchAll(/([A-Za-z][A-Za-z0-9]*)\s*=\s*["']([^"']*)["']/g) || []) result[item[1]] = item[2];
    return result;
  };
  const text = (tag) => xml.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'))?.[1]?.trim() || '';
  const resp = attrs('Resp');
  const device = attrs('DeviceInfo');
  const data = attrs('Data');
  const skey = attrs('Skey');
  // Fingpay's 2FA DTO examples use "0" for unused iris/palm type fields.
  return {
    errCode: resp.errCode || '', errInfo: resp.errInfo || '',
    fCount: resp.fCount || '0', fType: resp.fType || '',
    iCount: resp.iCount || '0', iType: resp.iType || (!resp.iCount || resp.iCount === '0' ? '0' : ''),
    pCount: resp.pCount || '0', pType: resp.pType || (!resp.pCount || resp.pCount === '0' ? '0' : ''),
    nmPoints: resp.nmPoints || '', qScore: resp.qScore || '',
    dpID: device.dpId || device.dpID || '', rdsID: device.rdsId || device.rdsID || '',
    rdsVer: device.rdsVer || '', dc: device.dc || '', mi: device.mi || '', mc: device.mc || '', ci: skey.ci || '',
    sessionKey: text('Skey'), hmac: text('Hmac'), PidDatatype: data.type || '', Piddata: text('Data'),
  };
};

const profileFor = (retailer) => ({
  name: retailer.name,
  email: retailer.email,
  phone: retailer.contactNumber,
  pan: retailer.panNumber,
  aadhaar: retailer.aadhaarNumber,
  shopName: retailer.businessName,
  shopAddress: retailer.businessAddress,
  city: retailer.address?.city,
  district: retailer.address?.district,
  state: retailer.address?.state,
});

const maskedAadhaar = (value) => {
  const valueDigits = digits(value);
  return valueDigits ? `XXXXXXXX${valueDigits.slice(-4)}` : null;
};
const responseObject = (value) => {
  let result = value && typeof value === 'object' ? value : {};
  for (let i = 0; i < 3 && result.data && typeof result.data === 'object' && !Array.isArray(result.data); i++) result = result.data;
  return result;
};
const transactionRecord = (response) => {
  let value = response;
  for (let i = 0; i < 4; i++) {
    if (Array.isArray(value?.data)) return value.data[0] || {};
    if (value?.data && typeof value.data === 'object') value = value.data;
    else return value || {};
  }
  return value || {};
};
const field = (value, ...keys) => {
  for (const key of keys) if (value?.[key] !== undefined && value[key] !== null) return value[key];
  return undefined;
};
const providerSucceeded = (response) => {
  if (fingpaySucceeded(response)) return true;
  const data = responseObject(response);
  return String(field(data, 'errorCode', 'responseCode', 'statusCode') || '') === '00' ||
    /^success$/i.test(String(field(data, 'transactionStatus', 'txnStatus', 'status') || ''));
};
const providerFailed = (response) => {
  const data = responseObject(response);
  return /^(?:failed|failure|reject(?:ed)?|declined)$/i.test(String(field(data, 'transactionStatus', 'txnStatus', 'status') || '')) ||
    /^(?:failed|failure|reject(?:ed)?|declined)$/i.test(String(field(data, 'errorCode', 'responseCode') || ''));
};
const transactionOutcome = (response) => {
  const data = transactionRecord(response);
  const status = field(data, 'transactionStatus', 'txnStatus');
  if (typeof status === 'boolean') return status;
  if (/^(?:true|success|successful)$/i.test(String(status || ''))) return true;
  if (/^(?:false|failed|failure|rejected|declined)$/i.test(String(status || ''))) return false;
  const code = String(field(data, 'transactionStatusCode', 'txnStatusCode') || '').trim().toUpperCase();
  if (code === 'FP009') return null;
  if (code) return code === '00';
  return null;
};
const financialTypeOf = (transaction) => ({ AEPS_WITHDRAWAL: 'CW', AADHAAR_PAY: 'M', AEPS_DEPOSIT: 'CD' })[transaction?.type] || null;
const reconcileFingpayFinancial = async (transaction, data, message) => {
  const type = financialTypeOf(transaction);
  if (!type) return false;
  const bankRRN = field(data, 'bankRRN', 'bankRrn', 'rrn', 'bankrrn') || transaction.metadata?.bankRRN;
  const fpTransactionId = field(data, 'fpTransactionId', 'fingpayTransactionId', 'transactionId') || transaction.metadata?.fpTransactionId;
  const providerTime = field(data, 'transactionTime', 'transactionDate');
  const report = await fingpayThreeWayRecon([{
    merchantTransactionId: transaction.metadata?.merchantTransactionId || transaction.transactionId,
    fingpayTransactionId: String(fpTransactionId || transaction.transactionId),
    transactionRrn: String(bankRRN || ''),
    responseCode: '00',
    transactionDate: providerTime || new Date().toLocaleDateString('en-GB').replaceAll('/', '-'),
    serviceType: type,
  }]);
  const accepted = report?.apiStatus === true || report?.status === true || String(report?.responseCode || '') === '00';
  if (!accepted) return false;
  const updates = { 'metadata.needsReconciliation': false, 'metadata.bankRRN': bankRRN || null, 'metadata.fpTransactionId': fpTransactionId || null };
  await Transaction.updateOne({ _id: transaction._id }, { $set: updates });
  if (type === 'CD') {
    await applyAepsDepositSuccess({ transactionId: transaction._id, userId: transaction.userId, amount: transaction.amount, providerRef: bankRRN || fpTransactionId, message, retailerWallet: AepsWallet, distributorWallet: AepsWallet });
  } else if (type === 'M') {
    await creditTradeInflow({ transactionId: transaction._id, userId: transaction.userId, amount: transaction.amount, providerRef: bankRRN || fpTransactionId, message, retailerGross: 0 });
  } else {
    await applyAepsWithdrawalSuccess({ transactionId: transaction._id, userId: transaction.userId, amount: transaction.amount, providerRef: bankRRN || fpTransactionId, message });
  }
  return true;
};

/**
 * GET /api/aeps/fingpay/status
 * Fingpay onboarding state is kept separately from Icchhamati's draft state.
 * This local status endpoint is the first step in the direct provider flow;
 * later onboarding actions update the Fingpay fields on this retailer only.
 */
export const getFingpayAepsStatus = async (req, res) => {
  try {
    const retailer = await Retailer.findById(req.user.id)
      .select('name email contactNumber panNumber aadhaarNumber businessName businessAddress address fingpayAeps.step fingpayAeps.stepAt fingpayAeps.deviceIMEI fingpayAeps.deviceName fingpayAeps.aadhaarBankIIN fingpayAeps.twoFactorAt fingpayAeps.aadhaarPayTwoFactorAt fingpayAeps.ekycProviderStatus fingpayAeps.bankKycProviderStatus +fingpayAeps.ekycOtpSentAt +fingpayAeps.ekycOtpVerifiedAt +fingpayAeps.ekycPrimaryKeyId +fingpayAeps.ekycEncodedTxnId +fingpayAeps.merchantLoginId +fingpayAeps.merchantLoginPin');
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });

    const rawStep = retailer.fingpayAeps?.step || (retailer.fingpayAeps?.merchantLoginId ? 'ekyc' : 'register');
    const otpVerifiedAt = retailer.fingpayAeps?.ekycOtpVerifiedAt ? new Date(retailer.fingpayAeps.ekycOtpVerifiedAt).getTime() : 0;
    const hasFreshVerifiedOtp = Boolean(
      otpVerifiedAt &&
      Date.now() - otpVerifiedAt < 15 * 60 * 1000 &&
      retailer.fingpayAeps?.ekycPrimaryKeyId &&
      retailer.fingpayAeps?.ekycEncodedTxnId
    );
    const step = rawStep === 'ekyc_biometric' && !hasFreshVerifiedOtp ? 'ekyc' : rawStep;
    const ekycOtpSent = step === 'ekyc' && rawStep === 'ekyc_biometric'
      ? false
      : Boolean(retailer.fingpayAeps?.ekycOtpSentAt);
    const ready = fingpayKycDone(retailer) && fingpayDailyAuthToday(retailer);
    const aadhaarPayReady = fingpayKycDone(retailer) && fingpayDailyAuthToday(retailer, 'AP');
    const merchantLoginId = retailer.fingpayAeps?.merchantLoginId || await previewFingpayMerchantLoginId();
    return res.status(200).json({
      success: true,
      data: {
        step,
        outletId: null,
        merchantLoginId,
        upicwReady: Boolean(retailer.fingpayAeps?.merchantLoginId && retailer.fingpayAeps?.merchantLoginPin),
        profile: profileFor(retailer),
        isMerchantKycComplete: fingpayKycDone(retailer),
        isDailyAuthDoneToday: ready,
        isAadhaarPayAuthDoneToday: aadhaarPayReady,
        deviceIMEI: retailer.fingpayAeps?.deviceIMEI || '',
        deviceName: retailer.fingpayAeps?.deviceName || '',
        bankIIN: retailer.fingpayAeps?.aadhaarBankIIN || '',
        ekycOtpSent,
        ekycProviderStatus: retailer.fingpayAeps?.ekycProviderStatus || '',
        bankKycProviderStatus: retailer.fingpayAeps?.bankKycProviderStatus || '',
        aadhaarPayEnabled: fingpayAadhaarPayEnabled(),
        checkedAt: retailer.fingpayAeps?.stepAt || null,
      },
    });
  } catch (error) {
    console.error('Fingpay AEPS status error:', error.message);
    return res.status(500).json({ success: false, message: 'Could not load Fingpay AEPS status.' });
  }
};

const unwrapList = (response) => {
  const candidates = [response, response?.data?.data, response?.data?.list, response?.data, response?.list];
  return candidates.find(Array.isArray) || [];
};

const fingpayBankRows = (response) => unwrapList(response).map((row) => ({
  iinno: String(row.iin ?? row.iinno ?? row.bankIIN ?? row.bankIin ?? ''),
  bankName: String(row.bankName ?? row.name ?? '').trim(),
})).filter((row) => /^\d{5,8}$/.test(row.iinno) && row.bankName);

const fingpayBankNameForIin = async (iin) => {
  const normalizedIin = digits(iin);
  if (!/^\d{5,8}$/.test(normalizedIin)) return '';
  const response = await fingpayGet('/fpaepsservice/api/bankdata/bank/details/');
  return fingpayBankRows(response).find((row) => row.iinno === normalizedIin)?.bankName || '';
};

export const getFingpayCompanyTypes = async (_req, res) => {
  try {
    const response = await fingpayGet('/fpaepsweb/api/onboarding/get/companyType/master');
    const rows = unwrapList(response).map((row) => ({
      code: String(row.mccCode ?? row.companyType ?? row.companyTypeId ?? row.id ?? row.code ?? ''),
      label: String(row.companyTypeName ?? row.typeName ?? row.name ?? row.description ?? row.mccDescription ?? '').trim(),
    })).filter((row) => /^\d+$/.test(row.code) && row.label);
    if (!rows.length) return res.status(502).json({ success: false, message: fingpayMessage(response, 'Fingpay company types are unavailable.') });
    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    return fail(res, 'company type lookup', error);
  }
};

export const getFingpayAepsStates = async (_req, res) => {
  try {
    const response = await fingpayGet('/fpaepsweb/api/onboarding/getstates');
    const rows = unwrapList(response).map((row) => ({
      code: String(row.stateId ?? row.stateCode ?? row.id ?? row.code ?? ''),
      label: String(row.stateName ?? row.state ?? row.name ?? row.description ?? '').trim(),
    })).filter((row) => /^\d+$/.test(row.code) && row.label);
    if (!rows.length) return res.status(502).json({ success: false, message: fingpayMessage(response, 'Fingpay state list is unavailable.') });
    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    return fail(res, 'state lookup', error);
  }
};

export const getFingpayAepsBanks = async (_req, res) => {
  try {
    const response = await fingpayGet('/fpaepsservice/api/bankdata/bank/details/');
    const rows = fingpayBankRows(response);
    if (!rows.length) return res.status(502).json({ success: false, message: fingpayMessage(response, 'Fingpay bank list is unavailable.') });
    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    return fail(res, 'bank list', error);
  }
};

/** Aadhaar Pay has a separate Fingpay IIN list from the AEPS bank list. */
export const getFingpayAadhaarPayBanks = async (_req, res) => {
  try {
    const response = await fingpayGet('/fpaepsservice/api/bankdata/bank/aadharpay');
    const rows = fingpayBankRows(response);
    if (!rows.length) return res.status(502).json({ success: false, message: fingpayMessage(response, 'Fingpay Aadhaar Pay bank list is unavailable.') });
    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    return fail(res, 'Aadhaar Pay bank lookup', error);
  }
};

const formatFingpayMerchantLoginId = (seq) => `SP${String(1000 + seq).padStart(6, '0')}`;

const previewFingpayMerchantLoginId = async () => {
  const doc = await Retailer.db.collection('counters').findOne({ _id: 'fingpay_merchant_login_id' });
  const current = Number(doc?.seq ?? 0);
  return formatFingpayMerchantLoginId(current + 1);
};

const nextFingpayMerchantLoginId = async () => {
  const result = await Retailer.db.collection('counters').findOneAndUpdate(
    { _id: 'fingpay_merchant_login_id' },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  const seq = Number(result?.seq ?? result?.value?.seq ?? 1);
  return formatFingpayMerchantLoginId(seq);
};

/** Create the Fingpay merchant directly; identity always comes from our KYC record. */
export const registerFingpayMerchant = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    if (retailer.fingpayAeps?.merchantLoginId) {
      return res.status(409).json({ success: false, message: 'Fingpay merchant registration already exists. Refresh status to continue.' });
    }
    const b = req.body || {};
    const coords = locationOf(b);
    const uploadedImage = (key) => req.files?.[key]?.[0]?.buffer?.toString('base64') || safe(b[key]);
    const merchantPanImage = uploadedImage('merchantPanImage');
    const maskedAadharImage = uploadedImage('maskedAadharImage');
    const backgroundImageOfShop = uploadedImage('backgroundImageOfShop');
    const merchantLoginId = await nextFingpayMerchantLoginId();
    const merchantLoginPin = safe(b.merchantLoginPin);
    const bankName = safe(b.bankName) || await fingpayBankNameForIin(b.bankIIN);
    const required = ['shopAddress', 'city', 'district', 'state', 'pincode', 'bankName', 'accountNumber', 'ifsc', 'branch', 'accountName'];
    const missing = required.filter((key) => !(key === 'bankName' ? bankName : safe(b[key])));
    if (!/^[A-Za-z0-9]{5,25}$/.test(merchantLoginId)) missing.push('merchantLoginId');
    if (!/^\d{4}$/.test(merchantLoginPin)) missing.push('merchantLoginPin');
    if (!Number.isInteger(Number(b.companyType)) || Number(b.companyType) <= 0) missing.push('companyType');
    if (!/^\d{5,8}$/.test(digits(b.bankIIN))) missing.push('bankIIN');
    if (!/^\d+$/.test(digits(b.stateCode))) missing.push('stateCode');
    for (const [key, image] of [['merchantPanImage', merchantPanImage], ['maskedAadharImage', maskedAadharImage], ['backgroundImageOfShop', backgroundImageOfShop]]) {
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length < 100) missing.push(key);
      else if (image.length > 8_000_000) return res.status(413).json({ success: false, message: `${key} is too large. Use a clear image under 5 MB.` });
    }
    if (!coords) missing.push('location');
    if (missing.length) return res.status(400).json({ success: false, message: `Complete the required Fingpay registration fields: ${[...new Set(missing)].join(', ')}.` });
    if (!/^\d{6}$/.test(digits(b.pincode))) return res.status(400).json({ success: false, message: 'Shop pincode must be exactly 6 digits.' });
    if (!/^\d{9,18}$/.test(digits(b.accountNumber))) return res.status(400).json({ success: false, message: 'Bank account number must be 9 to 18 digits.' });
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(safe(b.ifsc))) return res.status(400).json({ success: false, message: 'IFSC must be 11 characters: 4 letters, a zero, then 6 letters or digits. Check the IFSC on the bank passbook or cheque.' });
    if (digits(retailer.contactNumber).length !== 10 || safe(b.shopAddress).length < 11) {
      return res.status(400).json({ success: false, message: 'Fingpay requires a 10-digit merchant mobile and a shop address of at least 11 characters.' });
    }
    if (!retailer.panNumber || digits(retailer.aadhaarNumber).length !== 12) {
      return res.status(409).json({ success: false, message: 'Complete retailer PAN and Aadhaar KYC before Fingpay registration.' });
    }
    const config = fingpayConfig();
    const gstinNumber = safe(retailer.gstNumber) || safe(process.env.FINGPAY_SUPER_MERCHANT_GSTIN);
    const companyOrShopPan = safe(process.env.FINGPAY_SUPER_MERCHANT_PAN).toUpperCase() || safe(retailer.panNumber).toUpperCase();
    const payload = {
      username: config.superMerchantLoginId,
      password: md5(config.superMerchantPassword),
      supermerchantId: Number(config.superMerchantId),
      ipAddress: safe(req.ip),
      latitude: coords.latitude,
      longitude: coords.longitude,
      merchant: {
        merchantLoginId,
        merchantLoginPin: md5(merchantLoginPin),
        firstName: safe(retailer.name).split(/\s+/)[0],
        lastName: safe(retailer.name).split(/\s+/).slice(1).join(' ') || safe(retailer.name).split(/\s+/)[0],
        merchantPhoneNumber: digits(retailer.contactNumber),
        emailId: safe(retailer.email),
        companyLegalName: safe(retailer.businessName || retailer.name),
        userType: safe(retailer.name),
        companyType: Number(b.companyType),
        kyc: {
          userPan: safe(retailer.panNumber).toUpperCase(),
          aadhaarNumber: digits(retailer.aadhaarNumber),
          companyOrShopPan,
          ...(gstinNumber ? { gstinNumber } : {}),
          merchantPanImage,
          maskedAadharImage,
          shopAndPanImage: 'true',
        },
        merchantAddress: {
          merchantAddress1: safe(b.shopAddress),
          merchantAddress2: safe(b.addressLine2) || safe(b.shopAddress),
          merchantState: Number(b.stateCode),
          merchantCityName: safe(b.city),
          merchantDistrictName: safe(b.district),
          merchantPinCode: digits(b.pincode),
        },
        settlementV1: {
          companyBankAccountNumber: digits(b.accountNumber),
          bankIfscCode: safe(b.ifsc).toUpperCase(),
          companyBankName: bankName,
          bankBranchName: safe(b.branch),
          bankAccountName: safe(b.accountName),
        },
        merchantKycAddressData: {
          shopAddress: safe(b.shopAddress),
          shopCity: safe(b.city),
          shopDistrict: safe(b.district),
          shopState: Number(b.stateCode),
          shopPincode: digits(b.pincode),
          shopLatitude: coords.latitude,
          shopLongitude: coords.longitude,
          backgroundImageOfShop,
        },
        tradeBusinessProof: 'false',
        termsConditionCheck: 'true',
        cancelledChequeImages: 'false',
        physicalVerification: 'false',
        certificateOfIncorporationImage: 'false',
        videoKycWithLatLongData: 'True',
      },
    };
    const response = await fingpayPost('/fpaepsweb/api/onboarding/merchant/php/creation/v2', payload, {
      iv: '06f2f04cc530364f',
      contentType: 'text/xml',
    });
    if (!fingpaySucceeded(response)) {
      return res.status(400).json({ success: false, message: fingpayMessage(response, 'Fingpay merchant registration was declined.'), data: response?.data ?? null });
    }
    await setStep(retailer, 'ekyc', { merchantLoginId, merchantLoginPin, aadhaarBankIIN: digits(b.bankIIN) });
    return res.status(200).json({ success: true, message: fingpayMessage(response, 'Fingpay merchant registration submitted.'), data: { step: 'ekyc' } });
  } catch (error) {
    return fail(res, 'merchant registration', error);
  }
};

/** Sends the merchant's Fingpay eKYC OTP. */
export const sendFingpayEkycOtp = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const coords = locationOf(req.body);
    if (!retailer.fingpayAeps?.merchantLoginId || !coords) return res.status(409).json({ success: false, message: 'Complete merchant registration and allow location access first.' });
    const response = await fingpayPost('/fpekyc/api/ekyc/merchant/php/sendotp', {
      superMerchantId: Number(fingpayConfig().superMerchantId),
      merchantLoginId: retailer.fingpayAeps.merchantLoginId,
      transactionType: 'EKY',
      mobileNumber: digits(retailer.contactNumber),
      aadharNumber: digits(retailer.aadhaarNumber),
      panNumber: safe(retailer.panNumber).toUpperCase(),
      matmSerialNumber: safe(retailer.fingpayAeps.deviceIMEI || req.body?.deviceIMEI),
      ...coords,
    }, {
      iv: '06f2f04cc530364f',
      contentType: 'text/xml',
      plainHashOnly: true,
      headers: { deviceIMEI: safe(retailer.fingpayAeps.deviceIMEI || req.body?.deviceIMEI) },
    });
    if (!fingpaySucceeded(response)) return recoverOnboardingFailure(res, retailer, response, 'Could not send Fingpay eKYC OTP.');
    const d = responseObject(response);
    const primaryKeyId = Number(field(d, 'primaryKeyId', 'primarykeyId'));
    const encodeFPTxnId = safe(field(d, 'encodeFPTxnId', 'encodedFPTxnId'));
    if (!Number.isInteger(primaryKeyId) || primaryKeyId <= 0 || !encodeFPTxnId) {
      return res.status(502).json({ success: false, message: 'Fingpay OTP response did not include its eKYC transaction reference. Check eKYC status before retrying.' });
    }
    await setStep(retailer, 'ekyc', {
      ekycOtpSentAt: new Date(), ekycOtpVerifiedAt: null, ekycPrimaryKeyId: primaryKeyId, ekycEncodedTxnId: encodeFPTxnId,
      ekycTransactionId: safe(field(d, 'fingpayTransactionId', 'transactionId', 'txnId')) || null,
    });
    return res.status(200).json({ success: true, message: fingpayMessage(response, 'eKYC OTP sent.'), data: { step: 'ekyc', primaryKeyId, encodeFPTxnId } });
  } catch (error) {
    return fail(res, 'eKYC OTP', error);
  }
};

/** Verifies eKYC OTP; retailer identity and merchant id are never caller-selectable. */
export const verifyFingpayEkycOtp = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const otp = digits(req.body?.otp);
    if (!retailer.fingpayAeps?.merchantLoginId || !/^\d{4,8}$/.test(otp)) return res.status(400).json({ success: false, message: 'Enter the Fingpay eKYC OTP.' });
    if (!retailer.fingpayAeps?.ekycPrimaryKeyId || !retailer.fingpayAeps?.ekycEncodedTxnId) return res.status(409).json({ success: false, message: 'Send a fresh Fingpay eKYC OTP before verifying it.' });
    const response = await fingpayPost('/fpekyc/api/ekyc/merchant/php/validateotp', {
      superMerchantId: Number(fingpayConfig().superMerchantId),
      merchantLoginId: retailer.fingpayAeps.merchantLoginId,
      otp,
      primaryKeyId: retailer.fingpayAeps.ekycPrimaryKeyId,
      encodeFPTxnId: retailer.fingpayAeps.ekycEncodedTxnId,
    }, {
      iv: '06f2f04cc530364f',
      contentType: 'text/xml',
      plainHashOnly: true,
      headers: { deviceIMEI: safe(retailer.fingpayAeps.deviceIMEI || req.body?.deviceIMEI) },
    });
    if (!fingpaySucceeded(response)) return recoverOnboardingFailure(res, retailer, response, 'Fingpay eKYC OTP was not accepted.');
    await setStep(retailer, 'ekyc_biometric', { ekycOtpVerifiedAt: new Date() });
    return res.status(200).json({ success: true, message: fingpayMessage(response, 'eKYC OTP verified.'), data: { step: 'ekyc_biometric' } });
  } catch (error) {
    return fail(res, 'eKYC OTP verification', error);
  }
};

/** Completes biometric merchant eKYC using the Android RD capture XML. */
export const submitFingpayEkycBiometric = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const coords = locationOf(req.body);
    const captureResponse = fingpayCaptureResponse(req.body?.captureResponse);
    const bankIIN = digits(retailer.fingpayAeps?.aadhaarBankIIN || req.body?.bankIIN);
    if (!retailer.fingpayAeps?.merchantLoginId || !coords || !captureResponse || typeof captureResponse !== 'object') {
      return res.status(400).json({ success: false, message: 'Complete eKYC OTP and capture the retailer fingerprint first.' });
    }
    if (!/^\d{5,8}$/.test(bankIIN)) return res.status(400).json({ success: false, message: 'Select the retailer Aadhaar-linked bank before completing biometric eKYC.' });
    if (!retailer.fingpayAeps?.ekycPrimaryKeyId || !retailer.fingpayAeps?.ekycEncodedTxnId) return res.status(409).json({ success: false, message: 'Verify the Fingpay eKYC OTP before biometric authentication.' });
    const response = await fingpayPost('/fpekyc/api/ekyc/merchant/php/biometric', {
      superMerchantId: Number(fingpayConfig().superMerchantId),
      merchantLoginId: retailer.fingpayAeps.merchantLoginId,
      primaryKeyId: retailer.fingpayAeps.ekycPrimaryKeyId,
      encodeFPTxnId: retailer.fingpayAeps.ekycEncodedTxnId,
      requestRemarks: 'Merchant biometric eKYC',
      cardnumberORUID: {
        adhaarNumber: digits(retailer.aadhaarNumber),
        indicatorforUID: 0,
        nationalBankIdentificationNumber: bankIIN,
      },
      // Fingpay requires the RD capture response to be forwarded unchanged.
      // Aadhaar identity fields belong only under cardnumberORUID.
      captureResponse,
      ...coords,
    }, {
      iv: '06f2f04cc530364f',
      contentType: 'text/xml',
      plainHashOnly: true,
      headers: { deviceIMEI: safe(retailer.fingpayAeps.deviceIMEI || req.body?.deviceIMEI) },
    });
    if (!fingpaySucceeded(response)) return recoverOnboardingFailure(res, retailer, response, 'Fingpay biometric eKYC was not accepted.');
    await setStep(retailer, 'twofa');
    return res.status(200).json({ success: true, message: fingpayMessage(response, 'Merchant eKYC completed. Complete today’s AEPS login next.'), data: { step: 'twofa' } });
  } catch (error) {
    return fail(res, 'biometric eKYC', error);
  }
};

/** Checks Fingpay's onboarding eKYC or bank KYC status using the recorded OTP reference. */
export const checkFingpayMerchantKycStatus = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    if (!retailer.fingpayAeps?.merchantLoginId) return res.status(409).json({ success: false, message: 'Complete Fingpay merchant registration first.' });
    const kycType = String(req.body?.kycType || 'EKYC').toUpperCase() === 'BEKYC' ? 'BeKYC' : 'EKYC';
    const gstinNumber = safe(retailer.gstNumber) || safe(process.env.FINGPAY_SUPER_MERCHANT_GSTIN);
    const companyOrShopPan = safe(process.env.FINGPAY_SUPER_MERCHANT_PAN).toUpperCase() || safe(retailer.panNumber).toUpperCase();
    const payload = {
      merchantLoginId: retailer.fingpayAeps.merchantLoginId,
      superMerchantId: Number(fingpayConfig().superMerchantId),
      kycType,
      ...(retailer.fingpayAeps.ekycPrimaryKeyId ? { primaryKeyId: retailer.fingpayAeps.ekycPrimaryKeyId } : {}),
      ...(retailer.fingpayAeps.ekycEncodedTxnId ? { encodeFPTxnId: retailer.fingpayAeps.ekycEncodedTxnId } : {}),
    };
    const response = await fingpayPost('/fpekyc/api/ekyc/status/check', payload, { encrypt: false });
    const message = fingpayMessage(response, 'Fingpay KYC status is not available yet.');
    const providerStatus = response?.status === true ? message : `PENDING: ${message}`;
    if (kycType === 'BeKYC') {
      retailer.fingpayAeps.bankKycProviderStatus = providerStatus;
      await retailer.save();
    } else if (response?.status === true) {
      // Fingpay's authoritative status can confirm eKYC after a prior request
      // timed out or the local onboarding state failed to persist.
      await setStep(retailer, 'twofa', { ekycProviderStatus: providerStatus });
    } else {
      retailer.fingpayAeps.ekycProviderStatus = providerStatus;
      await retailer.save();
    }
    return res.status(200).json({
      success: true,
      data: { kycType, status: response?.status === true, statusCode: response?.statusCode ?? null, message, primaryKeyId: field(responseObject(response), 'primaryKeyId') ?? payload.primaryKeyId ?? null },
    });
  } catch (error) {
    return fail(res, 'merchant KYC status check', error);
  }
};

/** Registers the retailer's chosen RD serial number on the server. */
export const setFingpayAepsDevice = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const deviceIMEI = safe(req.body?.deviceIMEI);
    const deviceName = safe(req.body?.deviceName);
    if (!/^[-A-Za-z0-9]{5,40}$/.test(deviceIMEI) || !deviceName) return res.status(400).json({ success: false, message: 'Enter the scanner serial number and device type.' });
    retailer.fingpayAeps.deviceIMEI = deviceIMEI;
    retailer.fingpayAeps.deviceName = deviceName;
    await retailer.save();
    return res.status(200).json({ success: true, data: { deviceIMEI, deviceName } });
  } catch (error) {
    return fail(res, 'device registration', error);
  }
};

/** Fingpay daily biometric 2FA (AUO). */
export const submitFingpayAepsTwoFactor = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const coords = locationOf(req.body);
    const captureResponse = fingpayCaptureResponse(req.body?.captureResponse);
    const loginId = retailer.fingpayAeps?.merchantLoginId;
    const pin = retailer.fingpayAeps?.merchantLoginPin;
    const deviceIMEI = safe(retailer.fingpayAeps?.deviceIMEI || req.body?.deviceIMEI);
    const mobileNumber = digits(retailer.contactNumber);
    const aadhaarNumber = digits(retailer.aadhaarNumber);
    const serviceType = String(req.body?.serviceType || 'AEPS').toUpperCase() === 'AP' ? 'AP' : 'AEPS';
    const bankIIN = digits(serviceType === 'AP' ? req.body?.bankIIN : retailer.fingpayAeps?.aadhaarBankIIN);
    if (serviceType === 'AP' && !fingpayAadhaarPayEnabled()) {
      return res.status(403).json({ success: false, message: 'Fingpay Aadhaar Pay is not enabled for this account.' });
    }
    if (!loginId || !pin || !coords || !captureResponse || typeof captureResponse !== 'object' || !deviceIMEI || !/^\d{5,8}$/.test(bankIIN) || mobileNumber.length !== 10 || aadhaarNumber.length !== 12) {
      return res.status(400).json({ success: false, message: 'Complete merchant eKYC, verify the retailer bank and contact details, and capture the retailer fingerprint for daily login.' });
    }
    if (!fingpayKycDone(retailer)) return res.status(409).json({ success: false, message: 'Complete Fingpay merchant eKYC before daily login.' });
    const merchantTranId = reference('FPAUO');
    const response = await fingpayPost('/fpaepsservice/auth/tfauth/merchant/validate/aadhar', {
      superMerchantId: Number(fingpayConfig().superMerchantId),
      merchantUserName: loginId,
      merchantPin: md5(pin),
      transactionType: 'AUO',
      merchantTranId,
      serviceType,
      mobileNumber,
      requestRemarks: 'Shahparpay Fingpay daily biometric authentication',
      cardnumberORUID: {
        adhaarNumber: aadhaarNumber,
        indicatorforUID: 0,
        nationalBankIdentificationNumber: bankIIN,
        virtualId: '',
      },
      captureResponse,
      ...coords,
    }, { headers: { deviceIMEI } });
    const responseCode = String(field(transactionRecord(response), 'responseCode') ?? response?.responseCode ?? '').trim();
    if (responseCode !== '00') return recoverOnboardingFailure(res, retailer, response, 'Fingpay daily login was not accepted.');
    await setStep(retailer, 'ready', serviceType === 'AP' ? { aadhaarPayTwoFactorAt: new Date() } : {});
    return res.status(200).json({ success: true, message: fingpayMessage(response, `Fingpay ${serviceType === 'AP' ? 'Aadhaar Pay' : 'AEPS'} daily login completed.`), data: { step: 'ready', serviceType, merchantTranId } });
  } catch (error) {
    return fail(res, 'daily login', error);
  }
};

/** Allows returning to an earlier onboarding step if Fingpay rejects details or session state. */
export const resetFingpayOnboardingStep = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const targetStep = req.body?.targetStep === 'register' ? 'register' : req.body?.targetStep === 'ekyc' ? 'ekyc' : null;
    if (!targetStep) return res.status(400).json({ success: false, message: 'Specify a valid onboarding step.' });
    if (targetStep === 'register' && fingpayKycDone(retailer)) {
      return res.status(409).json({ success: false, message: 'Completed merchant eKYC cannot be reset to registration.' });
    }
    if (targetStep === 'ekyc' && !retailer.fingpayAeps?.merchantLoginId) {
      return res.status(409).json({ success: false, message: 'Complete merchant registration first.' });
    }
    await resetToOnboardingStep(retailer, targetStep);
    return res.status(200).json({
      success: true,
      message: targetStep === 'register' ? 'Returned to merchant registration.' : 'Returned to eKYC OTP step.',
      data: { step: targetStep },
    });
  } catch (error) {
    return fail(res, 'onboarding step reset', error);
  }
};

/** Fingpay mandates Aadhaar OTP for AEPS cash withdrawal/Aadhaar Pay above ₹4,000. */
export const sendFingpayAepsTxnOtp = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const b = req.body || {};
    const type = String(b.aepsType || '').toUpperCase();
    const amount = Number(b.amount);
    const aadhaar = digits(b.aadhaarNumber);
    const mobile = digits(b.customerMobile || b.mobileNumber);
    const bankIIN = digits(b.bankIIN || b.bankID);
    const coords = locationOf(b);
    if (!['CW', 'M'].includes(type) || (type === 'M' && !fingpayAadhaarPayEnabled()) || amount <= 4000 || amount > 10000 || aadhaar.length !== 12 || mobile.length !== 10 || !bankIIN || !coords) {
      return res.status(400).json({ success: false, message: 'Fingpay Aadhaar OTP applies to valid cash withdrawal/Aadhaar Pay requests above ₹4,000.' });
    }
    const loginId = retailer.fingpayAeps?.merchantLoginId;
    const pin = retailer.fingpayAeps?.merchantLoginPin;
    if (!loginId || !pin) return res.status(409).json({ success: false, message: 'Complete Fingpay merchant registration first.' });
    if (!fingpayDailyAuthToday(retailer, type === 'M' ? 'AP' : 'AEPS')) return res.status(403).json({ success: false, message: `Complete Fingpay ${type === 'M' ? 'Aadhaar Pay' : 'AEPS'} daily login before requesting Aadhaar OTP.` });
    const merchantTransactionId = reference('FPAOTP');
    const response = await fingpayPost('/fpaepsservice/api/auth/merchant/send/otp', {
      transactionType: type === 'CW' ? 'CO' : 'MO',
      serviceType: 'AEPS',
      mobileNumber: mobile,
      ...coords,
      requestRemarks: type === 'CW' ? 'Cash withdrawal Aadhaar OTP request' : 'Aadhaar Pay OTP request',
      merchantTransactionId,
      superMerchantId: Number(fingpayConfig().superMerchantId),
      merchantUserName: loginId,
      merchantPin: md5(pin),
      transactionAmount: amount.toFixed(2),
      cardnumberORUID: {
        nationalBankIdentificationNumber: bankIIN,
        indicatorforUID: '0',
        adhaarNumber: aadhaar,
        virtualId: '',
      },
    }, { headers: { deviceIMEI: safe(retailer.fingpayAeps.deviceIMEI || req.body?.deviceIMEI) } });
    if (!fingpaySucceeded(response)) return res.status(400).json({ success: false, message: fingpayMessage(response, 'Could not send Fingpay Aadhaar OTP.'), data: response?.data ?? null });
    const data = transactionRecord(response);
    const otpRefId = field(data, 'fpTransactionId', 'fingpayTransactionId', 'transactionId');
    if (!otpRefId) return res.status(502).json({ success: false, message: 'Fingpay sent the request but did not return its OTP reference. Check the transaction before retrying.' });
    return res.status(200).json({ success: true, message: fingpayMessage(response, 'Aadhaar OTP sent.'), data: { otpRefId: String(otpRefId), referenceNo: merchantTransactionId } });
  } catch (error) {
    return fail(res, 'Aadhaar OTP', error);
  }
};

/** Direct Fingpay AEPS product API. Financial rows settle only after Fingpay recon accepts them. */
export const transactFingpayAeps = async (req, res) => {
  let transaction;
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const b = req.body || {};
    const type = String(b.aepsType || '').toUpperCase();
    if (!fingpayDailyAuthToday(retailer, type === 'M' ? 'AP' : 'AEPS')) return res.status(403).json({ success: false, message: 'Complete the matching Fingpay daily biometric login first.' });
    const apiPaths = {
      CW: '/fpaepsservice/api/cashWithdrawal/merchant/withdrawal',
      BE: '/fpaepsservice/api/balanceInquiry/merchant/getBalance',
      MS: '/fpaepsservice/api/miniStatement/merchant/statement',
      CD: '/fpaepsservice/api/CashDeposit/merchant/deposit',
    };
    if (fingpayAadhaarPayEnabled()) apiPaths.M = '/fpaepsservice/api/aadhaarPay/merchant/pay';
    if (!apiPaths[type]) return res.status(400).json({ success: false, message: 'Unsupported Fingpay AEPS transaction type.' });
    const amount = Number(b.amount);
    const mobile = digits(b.customerMobile || b.mobileNumber);
    const aadhaar = digits(b.aadhaarNumber);
    const bankIIN = digits(b.bankIIN || b.bankID);
    const coords = locationOf(b);
    const captureResponse = fingpayCaptureResponse(b.pidData || b.captureResponse);
    if (aadhaar.length !== 12 || mobile.length !== 10 || !bankIIN || !coords || !captureResponse) {
      return res.status(400).json({ success: false, message: 'Customer Aadhaar, mobile, bank, location and a fresh fingerprint capture are required.' });
    }
    if (['CW', 'M', 'CD'].includes(type) && (!Number.isInteger(amount) || amount < 1 || amount > 10000)) {
      return res.status(400).json({ success: false, message: 'Enter a valid amount up to ₹10,000.' });
    }
    const loginId = retailer.fingpayAeps?.merchantLoginId;
    const pin = retailer.fingpayAeps?.merchantLoginPin;
    if (!loginId || !pin) return res.status(409).json({ success: false, message: 'Complete Fingpay merchant registration first.' });
    if (!fingpayDailyAuthToday(retailer, type === 'M' ? 'AP' : 'AEPS')) return res.status(403).json({ success: false, message: `Complete Fingpay ${type === 'M' ? 'Aadhaar Pay' : 'AEPS'} daily login before requesting Aadhaar OTP.` });

    const transactionId = reference(type === 'CD' ? 'FPCD' : type === 'M' ? 'FPAP' : 'FPAE');
    const financial = ['CW', 'M', 'CD'].includes(type);
    const txnType = type === 'CD' ? 'AEPS_DEPOSIT' : type === 'M' ? 'AADHAAR_PAY' : type === 'CW' ? 'AEPS_WITHDRAWAL' : type === 'BE' ? 'AEPS_BALANCE_ENQUIRY' : 'AEPS_MINI_STATEMENT';
    const metadata = {
      provider: 'fingpay',
      bankIIN,
      bankName: safe(b.bankName),
      aadhaar: maskedAadhaar(aadhaar),
      mobile,
      merchantTransactionId: transactionId,
      needsReconciliation: financial,
    };
    if (type === 'CD') {
      transaction = await lockFundsForTransaction(retailer._id, 'AEPS', -amount, {
        transactionId, userId: retailer._id, type: txnType, amount, metadata,
      });
    } else if (financial) {
      transaction = await Transaction.create({ transactionId, userId: retailer._id, type: txnType, amount, status: 'PENDING', metadata });
    }

    const config = fingpayConfig();
    const refKey = type === 'BE' ? 'merchantTransactionId' : 'merchantTranId';
    const gstinNumber = safe(retailer.gstNumber) || safe(process.env.FINGPAY_SUPER_MERCHANT_GSTIN);
    const companyOrShopPan = safe(process.env.FINGPAY_SUPER_MERCHANT_PAN).toUpperCase() || safe(retailer.panNumber).toUpperCase();
    const payload = {
      mobileNumber: mobile,
      paymentType: 'B',
      timestamp: fingpayTimestamp(),
      transactionType: type,
      ...coords,
      requestRemarks: `Shahparpay ${type}`,
      deviceTransactionId: transactionId,
      cardnumberORUID: {
        adhaarNumber: aadhaar,
        indicatorforUID: 0,
        nationalBankIdentificationNumber: bankIIN,
        virtualId: '',
      },
      captureResponse: { ...captureResponse, adhaarNumber: aadhaar, indicatorforUID: '0', nationalBankIdentificationNumber: bankIIN },
      languageCode: 'en',
      ...(type === 'BE' || type === 'MS' ? {} : { transactionAmount: amount.toFixed(2) }),
      ...(b.txnOtpRequestId ? { txnOtpRequestId: String(b.txnOtpRequestId) } : {}),
      [refKey]: transactionId,
      merchantLoginId: loginId,
      merchantUserName: loginId,
      merchantPin: md5(pin),
      superMerchantId: Number(config.superMerchantId),
    };
    const response = await fingpayPost(apiPaths[type], payload, {
      timeout: 180000,
      headers: { deviceIMEI: safe(b.deviceIMEI || retailer.fingpayAeps?.deviceIMEI) },
    });
    const data = transactionRecord(response);
    const message = fingpayMessage(response, 'Fingpay transaction could not be completed.');
    const bankRRN = field(data, 'bankRRN', 'bankRrn', 'rrn', 'bankrrn');
    const fpTransactionId = field(data, 'fpTransactionId', 'fingpayTransactionId', 'transactionId');
    const balance = field(data, 'balanceAmount', 'balance', 'availableBalance');
    const statement = field(data, 'miniStatementStructureModel', 'miniStatement', 'statement');
    const receipt = {
      aepsType: type,
      bankName: safe(b.bankName),
      aadhaar: maskedAadhaar(aadhaar),
      customerMobile: mobile,
      amount: amount || 0,
      referenceNo: transactionId,
      bankRRN,
      fpTransactionId,
      balanceAmount: balance,
      miniStatement: statement,
    };

    if (!financial) {
      const outcome = transactionOutcome(response);
      const ok = outcome === null ? providerSucceeded(response) : outcome;
      await recordAepsEnquiry({ userId: retailer._id, kind: type, ok, message, metadata: {
        ...metadata, bankBalance: balance, bankRRN, fpTransactionId,
        ...(type === 'MS' && statement ? { ministatement: statement } : {}),
      } });
      return res.status(ok ? 200 : 400).json({ success: ok, message, data: receipt });
    }

    transaction.metadata = { ...transaction.metadata, bankRRN: bankRRN || null, fpTransactionId: fpTransactionId || null };
    await transaction.save();
    const outcome = transactionOutcome(response);
    if (outcome === false || providerFailed(response)) {
      if (type === 'CD') await resolveTransaction(transactionId, 'FAILED', message, 'AEPS');
      else await Transaction.updateOne({ _id: transaction._id, status: { $in: ['PENDING', 'PROCESSING'] } }, { $set: { status: 'FAILED', 'metadata.needsReconciliation': false, 'metadata.gatewayMessage': message } });
      return res.status(400).json({ success: false, status: 'FAILED', message, data: receipt });
    }
    if (outcome !== true) {
      await Transaction.updateOne({ _id: transaction._id }, { $set: { status: 'PROCESSING', 'metadata.needsReconciliation': true, 'metadata.gatewayMessage': message } });
      return res.status(202).json({ success: false, status: 'PROCESSING', message: 'Fingpay has not confirmed the transaction. Do not retry or hand over cash yet.', data: receipt });
    }

    const reconAccepted = await reconcileFingpayFinancial(transaction, data, message);
    if (!reconAccepted) {
      await Transaction.updateOne({ _id: transaction._id }, { $set: { status: 'PROCESSING', 'metadata.needsReconciliation': true } });
      return res.status(202).json({ success: false, status: 'PROCESSING', message: 'Fingpay reconciliation is pending. Do not retry or hand over cash yet.', data: receipt });
    }
    await Transaction.updateOne({ _id: transaction._id }, { $set: { 'metadata.bankBalance': Number.isFinite(Number(balance)) ? Number(balance) : null } });
    return res.status(200).json({ success: true, message, data: receipt });
  } catch (error) {
    if (transaction?._id) {
      await Transaction.updateOne({ _id: transaction._id, status: { $in: ['PENDING', 'PROCESSING'] } }, { $set: { status: 'PROCESSING', 'metadata.needsReconciliation': true } }).catch(() => {});
    }
    return fail(res, 'transaction', error);
  }
};

/** Status check is the only safe way to resolve an AEPS timeout; do not re-submit the fingerprint. */
export const checkFingpayAepsTransaction = async (req, res) => {
  try {
    const retailer = await ownMerchant(req);
    if (!retailer) return res.status(404).json({ success: false, message: 'Retailer not found.' });
    const transaction = await Transaction.findOne({
      $or: [
        { transactionId: String(req.body?.transactionId || '') },
        { 'metadata.merchantTransactionId': String(req.body?.transactionId || '') },
      ],
      userId: retailer._id,
      'metadata.provider': 'fingpay',
      type: { $in: ['AEPS_WITHDRAWAL', 'AADHAAR_PAY', 'AEPS_DEPOSIT'] },
    });
    if (!transaction) return res.status(404).json({ success: false, message: 'Fingpay transaction not found.' });
    if (['SUCCESS', 'FAILED'].includes(transaction.status)) return res.status(200).json({ success: true, data: transaction });
    const config = fingpayConfig();
    const merchantLoginId = retailer.fingpayAeps?.merchantLoginId;
    const merchantPin = retailer.fingpayAeps?.merchantLoginPin;
    if (!merchantLoginId || !merchantPin) return res.status(409).json({ success: false, message: 'Fingpay merchant login is not configured.' });
    const merchantTranId = transaction.metadata?.merchantTransactionId || transaction.transactionId;
    const hash = crypto.createHash('sha256')
      .update(`${merchantTranId}+${merchantLoginId.toLowerCase()}+${config.superMerchantLoginId.toLowerCase()}`)
      .digest('base64');
    const statusPaths = {
      AEPS_WITHDRAWAL: `/fpaepsweb/api/auth/merchantInfo/statusCheckV2/${encodeURIComponent(merchantLoginId)}/cashWithdrawal/v2`,
      AADHAAR_PAY: `/fpaepsweb/api/auth/merchantInfo/statusCheckV3/aadhaarPay/${encodeURIComponent(merchantLoginId)}`,
      AEPS_DEPOSIT: `/fpaepsweb/api/auth/merchantInfo/statusCheckV2/${encodeURIComponent(merchantLoginId)}/cashDeposit`,
    };
    const response = await fingpayPost(statusPaths[transaction.type], {
      merchantTranId,
      merchantLoginId,
      merchantPassword: md5(merchantPin),
      superMerchantId: Number(config.superMerchantId),
      superMerchantPassword: md5(config.superMerchantPassword),
      hash,
    }, { encrypt: false, timeout: 60000 });
    const data = transactionRecord(response);
    const message = fingpayMessage(response, 'Fingpay transaction status is pending.');
    const outcome = transactionOutcome(response);
    if (outcome === true) {
      const settled = await reconcileFingpayFinancial(transaction, data, message);
      if (!settled) return res.status(202).json({ success: false, status: 'PROCESSING', message: 'Fingpay transaction is successful but reconciliation is pending. Do not retry or hand over cash yet.' });
    } else if (outcome === false || providerFailed(response)) {
      if (transaction.type === 'AEPS_DEPOSIT') await resolveTransaction(transaction.transactionId, 'FAILED', message, 'AEPS');
      else await Transaction.updateOne({ _id: transaction._id, status: { $in: ['PENDING', 'PROCESSING'] } }, { $set: { status: 'FAILED', 'metadata.needsReconciliation': false, 'metadata.gatewayMessage': message } });
    } else {
      return res.status(202).json({ success: false, status: 'PROCESSING', message: 'Fingpay has not returned a final status. Check again later; do not retry the transaction.' });
    }
    const saved = await Transaction.findById(transaction._id);
    return res.status(200).json({ success: saved?.status === 'SUCCESS', status: saved?.status, message, data: saved });
  } catch (error) {
    return fail(res, 'transaction status', error);
  }
};
