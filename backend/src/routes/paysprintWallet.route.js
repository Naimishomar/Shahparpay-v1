import express from 'express';
import multer from 'multer';
import {
  getPaysprintBalances,
  transferAepsToMain,
  getBanks,
  syncBanks,
  addBank,
  deleteBank,
  getBankStatus,
  uploadBankDocument,
  getSettlementConfig,
  settle,
  settlementStatus,
  getHistory,
} from '../controllers/paysprintWallet.controller.js';

// Mounted at /api/aeps/paysprint-wallet, behind auth and the PaySprint provider check.
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 4 } });

router.get('/balance', getPaysprintBalances);
router.post('/transfer', transferAepsToMain);
router.get('/history', getHistory);

router.get('/banks', getBanks);
router.get('/banks/sync', syncBanks);
router.post('/banks', addBank);
router.post(
  '/banks/document',
  upload.fields([
    { name: 'passbook', maxCount: 1 },
    { name: 'panimage', maxCount: 1 },
    { name: 'front_aadhar', maxCount: 1 },
    { name: 'back_aadhar', maxCount: 1 },
  ]),
  uploadBankDocument
);
router.get('/banks/:id/status', getBankStatus);
router.delete('/banks/:id', deleteBank);

router.get('/settle/config', getSettlementConfig);
router.post('/settle', settle);
router.post('/settle/status', settlementStatus);

export default router;
