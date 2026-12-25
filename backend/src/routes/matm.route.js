import express from 'express';
import * as icchhamati from '../controllers/icchhamatiMatm.controller.js';
import * as paysprint from '../controllers/paysprintMatm.controller.js';
import * as fingpay from '../controllers/fingpayMatm.controller.js';
import { authMiddlewares } from '../middlewares/auth.middleware.js';
import { requireService } from '../middlewares/service.middleware.js';
import { usesAepsProvider } from '../utils/services.js';

const router = express.Router();
router.use(authMiddlewares);
router.use(requireService('matm'));

// Micro ATM on the retailer's selected provider: PaySprint, Icchhamati or Fingpay.
// The same paths serve both; the retailer never reaches the other's handler.
export const onProvider = (paysprintHandler, icchhamatiHandler, fingpayHandler = null) => (req, res, next) => {
  if (usesAepsProvider(req.user, 'paysprint')) {
    return paysprintHandler
      ? paysprintHandler(req, res, next)
      : res.status(404).json({ success: false, message: 'Not available for PaySprint Micro ATM.' });
  }
  if (usesAepsProvider(req.user, 'fingpay')) {
    return fingpayHandler
      ? fingpayHandler(req, res, next)
      : res.status(404).json({ success: false, message: 'Not available for Fingpay Micro ATM.' });
  }
  return icchhamatiHandler
    ? icchhamatiHandler(req, res, next)
    : res.status(404).json({ success: false, message: 'Not available for this Micro ATM.' });
};

router.post('/config', onProvider(paysprint.getMatmConfig, icchhamati.getMatmConfig, fingpay.getFingpayMatmConfig));
router.post('/request', onProvider(paysprint.processMatm, icchhamati.submitMatmResult, fingpay.submitFingpayMatmResult));
router.post('/status', onProvider(paysprint.checkMatmStatus, null));
router.get('/sdk', onProvider(null, icchhamati.getMatmSdkConfig, fingpay.getFingpayMatmConfig));
router.get('/history', onProvider(paysprint.getMatmHistory, icchhamati.getMatmHistory, fingpay.getFingpayMatmHistory));

export default router;
