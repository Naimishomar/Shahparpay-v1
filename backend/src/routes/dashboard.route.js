import express from 'express';
import {
  getRetailerStats,
  getRecentTransactions,
  getCommissionByDay,
  checkRecentTransactionStatus,
} from '../controllers/dashboard.controller.js';
import { authMiddlewares } from '../middlewares/auth.middleware.js';

const router = express.Router();

const verifyRole = (role) => (req, res, next) => {
  if (req.user && req.user.role === role) {
    return next();
  }
  return res.status(403).json({ success: false, message: 'Forbidden: Access denied' });
};

router.get('/retailer', authMiddlewares, verifyRole('retailer'), getRetailerStats);
router.get('/recent-transactions', authMiddlewares, getRecentTransactions);
router.post('/transactions/:transactionId/check-status', authMiddlewares, checkRecentTransactionStatus);
router.get('/commission-by-day', authMiddlewares, getCommissionByDay);

export default router;
