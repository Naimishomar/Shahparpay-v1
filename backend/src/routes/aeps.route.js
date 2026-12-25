import express from 'express';
import {
  balanceEnquiry,
  getBankList,
  cashWithdrawal,
  cashDeposit,
  miniStatement,
  cashWithdrawalTxnStatus,
  sendMerchantOtp,
  resendMerchantOtp,
  verifyMerchantOtp,
  dailyAuth,
  getMerchantStatus,
  getPidOptions,
  activateMerchant,
  initiateAepsTxnOtp,
  verifyAllPipes,
  getPipeOnboardingPlan,
} from '../controllers/aepsPayment.controller.js';
import { onboardTransactionCallback, onboardStatusCallback } from '../controllers/onboardCallback.controller.js';
import { getBaseLocation, updateBaseLocation } from '../controllers/aepsLocation.controller.js';
import icchhamatiAepsRoutes from './icchhamatiAeps.route.js';
import paysprintWalletRoutes from './paysprintWallet.route.js';
import fingpayAepsRoutes from './fingpayAeps.route.js';
import { cacheFor } from '../middlewares/cache.middleware.js';
import { authMiddlewares } from '../middlewares/auth.middleware.js';
import { requireService, requirePaysprintRetailer } from '../middlewares/service.middleware.js';

const router = express.Router();

// Provider-specific AEPS flows.
router.use('/icchhamati', icchhamatiAepsRoutes);
router.use('/fingpay', fingpayAepsRoutes);

// Everything below is PaySprint's. The admin picks a retailer's provider(s);
// only a retailer on PaySprint gets in, and only as themselves (see
// requirePaysprintRetailer). Others use /api/aeps/icchhamati.
const paysprint = requirePaysprintRetailer;

// The PaySprint Main / AEPS wallets: balance, AEPS -> Main transfer, settlement.
router.use('/paysprint-wallet', authMiddlewares, paysprint, paysprintWalletRoutes);

// PaySprint server-to-server onboarding callbacks. Deliberately outside
// authMiddlewares — they carry PAYSPRINT_CALLBACK_KEY instead of a user token.
router.post('/onboard/callback/transaction', onboardTransactionCallback);
router.post('/onboard/callback/status', onboardStatusCallback);

// Merchant Status
router.get('/merchant-status', authMiddlewares, paysprint, getMerchantStatus);
router.get('/pipes/verify', authMiddlewares, paysprint, verifyAllPipes);
router.get('/onboarding/plan', authMiddlewares, paysprint, getPipeOnboardingPlan);
router.post('/get-pid-options', authMiddlewares, paysprint, getPidOptions);

// Core AEPS Services
router.get('/banks', cacheFor(6 * 3600), getBankList);
router.post('/balance-enquiry', authMiddlewares, requireService('aeps'), paysprint, balanceEnquiry);
router.post('/initiate-otp', authMiddlewares, requireService('aeps'), paysprint, initiateAepsTxnOtp);
router.post('/cash-withdrawal', authMiddlewares, requireService('aeps'), paysprint, cashWithdrawal);
router.post('/cash-deposit', authMiddlewares, requireService('aeps'), paysprint, cashDeposit);
// No Aadhaar Pay on PaySprint: a PaySprint retailer gets BE, CW, MS and CD only.
router.post('/mini-statement', authMiddlewares, requireService('aeps'), paysprint, miniStatement);
router.post('/txn-status', authMiddlewares, paysprint, cashWithdrawalTxnStatus);

// Merchant eKYC & Auth
router.post('/kyc/send-otp', authMiddlewares, paysprint, sendMerchantOtp);
router.post('/kyc/resend-otp', authMiddlewares, paysprint, resendMerchantOtp);
router.post('/kyc/verify-otp', authMiddlewares, paysprint, verifyMerchantOtp);
router.post('/kyc/activate-merchant', authMiddlewares, paysprint, activateMerchant);
router.post('/daily-auth', authMiddlewares, paysprint, dailyAuth);

// Shop location registered with PaySprint for geo-fencing. Capped by the
// provider at three changes per calendar year, so the GET reports what is left.
router.get('/base-location', authMiddlewares, paysprint, getBaseLocation);
router.post('/base-location', authMiddlewares, paysprint, updateBaseLocation);

export default router;
