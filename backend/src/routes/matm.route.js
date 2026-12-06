import express from 'express';
import * as icchhamati from '../controllers/icchhamatiMatm.controller.js';
import * as paysprint from '../controllers/paysprintMatm.controller.js';
import { authMiddlewares } from '../middlewares/auth.middleware.js';
import { requireService } from '../middlewares/service.middleware.js';
import { usesAepsProvider } from '../utils/services.js';

const router = express.Router();
router.use(authMiddlewares);
router.use(requireService('matm'));

// Micro ATM on the retailer's provider: PaySprint (Fino) or Icchhamati (Fingpay).
// The same paths serve both; the retailer never reaches the other's handler.
export const onProvider = (paysprintHandler, icchhamatiHandler) => (req, res, next) => {
  if (usesAepsProvider(req.user, 'paysprint')) {
    return paysprintHandler
      ? paysprintHandler(req, res, next)
      : res.status(404).json({ success: false, message: 'Not available for PaySprint Micro ATM.' });
  }
  return icchhamatiHandler
    ? icchhamatiHandler(req, res, next)
    : res.status(404).json({ success: false, message: 'Not available for this Micro ATM.' });
};

router.post('/config', onProvider(paysprint.getMatmConfig, icchhamati.getMatmConfig));
router.post('/request', onProvider(paysprint.processMatm, icchhamati.submitMatmResult));
router.post('/status', onProvider(paysprint.checkMatmStatus, null));
router.get('/sdk', onProvider(null, icchhamati.getMatmSdkConfig));
router.get('/history', icchhamati.getMatmHistory);

export default router;
