import { Router } from 'express';
import {
  loginUser,
  sendLoginOtp,
  verifyLoginOtp,
  sendSignupMobileOtp,
  verifySignupMobileOtp,
  sendVerificationOtp,
  sendPasswordOtp,
  createDistributor,
  createRetailer,
  refreshAccessToken,
  logoutUser,
  verifyEmailOtp,
  generateAadhaarOtp,
  verifyAadhaarOtp,
  verifyPan,
  generateOnboardUrl,
  updateKycStatus,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  readAadhaarAddress,
  signupRetailer,
} from '../controllers/auth.controller.js';
import { createSignupFeeQr, getTopupStatus } from '../controllers/topup.controller.js';
import { authMiddlewares } from '../middlewares/auth.middleware.js';
import { upload } from '../middlewares/multer.middleware.js';
import { authLimiter } from '../middlewares/rateLimit.middleware.js';
import { requireAepsProvider } from '../middlewares/service.middleware.js';

const router = Router();

router.post('/login', authLimiter, loginUser);
router.post('/login/send-otp', authLimiter, sendLoginOtp);
router.post('/verify-login-otp', authLimiter, verifyLoginOtp);
router.post('/signup/send-mobile-otp', authLimiter, sendSignupMobileOtp);
router.post('/signup/verify-mobile-otp', authLimiter, verifySignupMobileOtp);
router.post('/forgot-password', authLimiter, forgotPassword);
router.post('/reset-password', authLimiter, resetPassword);
router.post('/send-verification-otp', authLimiter, sendVerificationOtp);
router.post('/send-password-otp', authLimiter, authMiddlewares, sendPasswordOtp);
router.post('/verify-email-otp', authLimiter, verifyEmailOtp);
router.post('/refresh-token', refreshAccessToken);
router.post('/logout', authMiddlewares, logoutUser);
router.put('/update-profile', authMiddlewares, upload.single('profilePicture'), updateProfile);
router.put('/change-password', authLimiter, authMiddlewares, changePassword);

// PaySprint AEPS merchant onboarding. A retailer must be on PaySprint; each
// handler also checks the caller owns the merchant code (canActOnMerchant).
const paysprintOnly = requireAepsProvider('paysprint');
router.post('/paysprint/aadhaar/send-otp', authMiddlewares, paysprintOnly, generateAadhaarOtp);
router.post('/paysprint/aadhaar/verify-otp', authMiddlewares, paysprintOnly, verifyAadhaarOtp);
router.post('/paysprint/pan/verify', authMiddlewares, paysprintOnly, verifyPan);
router.post('/paysprint/get-onboard-url', authMiddlewares, paysprintOnly, generateOnboardUrl);
router.post('/paysprint/update-kyc-status', authMiddlewares, paysprintOnly, updateKycStatus);

router.post(
  '/create-distributor',
  authMiddlewares,
  upload.fields([
    { name: 'profilePicture', maxCount: 1 },
    { name: 'aadhaarPicture', maxCount: 1 },
    { name: 'panPicture', maxCount: 1 },
  ]),
  createDistributor
);

router.post(
  '/create-retailer',
  authMiddlewares,
  upload.fields([
    { name: 'profilePicture', maxCount: 1 },
    { name: 'aadhaarPicture', maxCount: 1 },
    { name: 'panPicture', maxCount: 1 },
  ]),
  createRetailer
);

// A retailer signing up on their own: same form, no distributor, waits for an admin.
router.post(
  '/signup-retailer',
  authLimiter,
  upload.fields([
    { name: 'profilePicture', maxCount: 1 },
    { name: 'aadhaarPicture', maxCount: 1 },
    { name: 'panPicture', maxCount: 1 },
  ]),
  signupRetailer
);

// The ₹99 self-signup onboarding charge. Under /api/auth because a pending account is refused everywhere else.
router.post('/signup-fee/qr', authMiddlewares, createSignupFeeQr);
router.get('/signup-fee/status/:transactionId', authMiddlewares, getTopupStatus);

// Onboarding: the address from the QR on the back of an Aadhaar photo.
// Public: the self-signup form uses it before there is an account. Reads only, keeps nothing.
router.post('/aadhaar-address', authLimiter, upload.single('image'), readAadhaarAddress);

export default router;
