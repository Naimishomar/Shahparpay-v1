import express from 'express';
import multer from 'multer';
import {
  getSavedBanks,
  syncSavedBanks,
  addSettlementBank,
  sendSettlementBankOtp,
  sendSettlementBankDeleteOtp,
  verifySettlementBank,
  deleteSettlementBank,
  getSettlementAccountStatus,
  uploadSettlementDocument,
  initiateSettlement,
  checkSettlementStatus,
  getSettlementHistory,
} from '../controllers/settlement.controller.js';
import { authMiddlewares } from '../middlewares/auth.middleware.js';
import { requireAepsProvider } from '../middlewares/service.middleware.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

// Trade wallet settlement over Icchhamati payout. A PaySprint retailer settles
// over PaySprint payout instead (/api/aeps/paysprint-wallet).
router.use(authMiddlewares, requireAepsProvider('icchhamati'));

router.get('/saved-banks', getSavedBanks);
router.get('/sync-banks', syncSavedBanks);
router.post('/add-bank', addSettlementBank);
router.post('/bank-otp', sendSettlementBankOtp);
router.post('/bank-delete-otp', sendSettlementBankDeleteOtp);
router.post('/bank-verify', verifySettlementBank);
router.delete('/bank/:id', deleteSettlementBank);
router.get('/account-status/:id', getSettlementAccountStatus);
router.post(
  '/upload-document',
  upload.fields([
    { name: 'passbook', maxCount: 1 },
    { name: 'panimage', maxCount: 1 },
    { name: 'front_aadhar', maxCount: 1 },
    { name: 'back_aadhar', maxCount: 1 },
  ]),
  uploadSettlementDocument
);
router.post('/initiate', initiateSettlement);
router.post('/status', checkSettlementStatus);
router.get('/history', getSettlementHistory);

export default router;
