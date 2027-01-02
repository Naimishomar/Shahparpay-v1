import express from 'express';
import multer from 'multer';
import { authMiddlewares } from '../middlewares/auth.middleware.js';
import { requireAepsProvider, requireService } from '../middlewares/service.middleware.js';
import {
  initiateFingpayUpiCashWithdrawal,
  checkFingpayUpiCashWithdrawal,
  fingpayUpiCashWithdrawalHistory,
} from '../controllers/fingpayUpiCashWithdrawal.controller.js';
import {
  getFingpayAepsStatus,
  registerFingpayMerchant,
  sendFingpayEkycOtp,
  verifyFingpayEkycOtp,
  submitFingpayEkycBiometric,
  setFingpayAepsDevice,
  submitFingpayAepsTwoFactor,
  transactFingpayAeps,
  sendFingpayAepsTxnOtp,
  getFingpayCompanyTypes,
  getFingpayAepsStates,
  getFingpayAepsBanks,
  getFingpayAadhaarPayBanks,
  checkFingpayAepsTransaction,
  checkFingpayMerchantKycStatus,
  resetFingpayOnboardingStep,
} from '../controllers/fingpayAeps.controller.js';

const router = express.Router();
const onboardingImages = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 3 } });
router.use(authMiddlewares, requireAepsProvider('fingpay'));
router.get('/status', getFingpayAepsStatus);
router.get('/company-types', getFingpayCompanyTypes);
router.get('/states', getFingpayAepsStates);
router.get('/banks', getFingpayAepsBanks);
router.get('/aadhaar-pay-banks', getFingpayAadhaarPayBanks);
router.post('/register', onboardingImages.fields([
  { name: 'merchantPanImage', maxCount: 1 },
  { name: 'maskedAadharImage', maxCount: 1 },
  { name: 'backgroundImageOfShop', maxCount: 1 },
]), registerFingpayMerchant);
router.post('/ekyc/send-otp', requireService('aeps'), sendFingpayEkycOtp);
router.post('/ekyc/verify-otp', requireService('aeps'), verifyFingpayEkycOtp);
router.post('/ekyc/biometric', requireService('aeps'), submitFingpayEkycBiometric);
router.post('/ekyc/status-check', requireService('aeps'), checkFingpayMerchantKycStatus);
router.post('/reset-step', requireService('aeps'), resetFingpayOnboardingStep);
router.post('/device', setFingpayAepsDevice);
router.post('/2fa', requireService('aeps'), submitFingpayAepsTwoFactor);
router.post('/txn-otp', requireService('aeps'), sendFingpayAepsTxnOtp);
router.post('/transaction', requireService('aeps'), transactFingpayAeps);
router.post('/transaction/status', checkFingpayAepsTransaction);
router.post('/upicw/initiate', requireService('aeps'), initiateFingpayUpiCashWithdrawal);
router.post('/upicw/status', checkFingpayUpiCashWithdrawal);
router.get('/upicw/history', fingpayUpiCashWithdrawalHistory);
export default router;
