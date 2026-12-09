import Retailer from '../models/users/retailer.model.js';
import MainWallet from '../models/mainWallet.model.js';
import Transaction from '../models/transaction.model.js';
import { getDistributorCommission, PAN_RATES, settleCommissions } from '../utils/wallet.util.js';
import {
  getEsevaCoreBaseUrl,
  getEsevaCredentials,
  isAgentNotFoundError,
  postEsevaWithAgentSync,
  syncEsevaAgent,
} from '../utils/esevaAgent.util.js';

// ==========================================
// eSevaTech PAN Service / PAN Coupon APIs
// Docs: apply_pan_service.php, apply_pan_coupon.php, service-status.php, coupon-status.php
// ==========================================

const ESEVA_BASE_URL = getEsevaCoreBaseUrl;

// Fixed per-application PAN service charge. Used as a hard floor for the wallet
// balance check and as a fallback amount when the provider omits final_amount.
const PAN_APPLICATION_FEE = 107;

/** Register the authenticated retailer in eSevaTech before PAN services are used. */
export const registerEsevaPanAgent = async (req, res) => {
  try {
    if (req.user?.role !== 'retailer') {
      return res.status(403).json({ success: false, message: 'Only retailers can register an eSevaTech PAN agent.' });
    }

    const retailer = await Retailer.findById(req.user.id);
    if (!retailer) {
      return res.status(404).json({ success: false, message: 'Retailer not found' });
    }

    const result = await syncEsevaAgent(retailer, { status: 'Approved' });
    if (!result.success) {
      return res.status(400).json({
        success: false,
        error_code: result.error_code,
        message: result.message || 'Failed to register agent with eSevaTech',
        client_ip: result.client_ip,
      });
    }

    return res.status(200).json({
      success: true,
      message: result.message || 'Agent registered with eSevaTech successfully',
      data: result.data || {},
    });
  } catch (error) {
    console.error('eSevaTech PAN agent registration error:', error);
    return res.status(500).json({ success: false, message: 'Could not register agent with eSevaTech' });
  }
};

const getRetailerWithWallet = async (userId) => {
  const retailer = await Retailer.findById(userId);
  if (!retailer) {
    return { error: 'Retailer not found' };
  }

  const mainWallet = await MainWallet.findOne({ userId: retailer._id });
  const balance = mainWallet ? mainWallet.balance : 0;

  return { retailer, balance };
};

// Takes the fee before the provider is called. Checking the balance and debiting
// only after eSevaTech answered let parallel requests buy on one balance.
const holdFee = (retailer, fee) =>
  MainWallet.findOneAndUpdate(
    { userId: retailer._id, balance: { $gte: fee } },
    { $inc: { balance: -fee } },
    { returnDocument: 'after' }
  );
const releaseFee = (retailer, fee) =>
  MainWallet.updateOne({ userId: retailer._id }, { $inc: { balance: fee } });

// Map eSevaTech status strings to our Transaction status enum
const mapEsevaStatus = (status) => {
  if (!status) return 'PENDING';
  const s = String(status).toUpperCase();
  if (s.includes('COMPLET') || s.includes('SUCCESS')) return 'SUCCESS';
  if (s.includes('APPROV')) return 'APPROVED';
  if (s.includes('REJECT')) return 'REJECTED';
  if (s.includes('PROCESS')) return 'PROCESSING';
  if (s.includes('SUBMIT')) return 'PENDING';
  return 'PENDING';
};

// Atomically debit the fee from the retailer MainWallet, then pay the
// rate-card commission split (retailer, distributor, admin) per application or
// coupon. The provider's own net_commission is kept in metadata only.
const applyWalletImpact = async ({
  retailer,
  heldWallet,
  finalAmount,
  units,
  transactionId,
  type,
  status,
  metadata,
}) => {
  const fee = Number(finalAmount) || 0;

  const updatedWallet =
    heldWallet ||
    (await MainWallet.findOneAndUpdate(
      { userId: retailer._id, balance: { $gte: fee } },
      { $inc: { balance: -fee } },
      { returnDocument: 'after' }
    ));

  if (!updatedWallet) {
    return { error: 'Insufficient wallet balance' };
  }

  const split = await settleCommissions({
    retailerId: retailer._id,
    retailerGross: PAN_RATES.retailer * units,
    distributorGross: getDistributorCommission(type) * units,
    pool: (PAN_RATES.fee - PAN_RATES.apiCost) * units,
  });

  const transaction = await Transaction.create({
    transactionId,
    userId: retailer._id,
    type,
    amount: fee,
    commissions: { ...split, chargeDeducted: fee },
    status,
    metadata,
  });

  const newBalance =
    Math.round((updatedWallet.balance + split.retailerEarned - split.retailerTds) * 100) / 100;
  return { transaction, newBalance };
};

/**
 * 1. Submit PAN Service application via eSevaTech
 * @route POST /api/pan/eseva/apply-service
 */
export const applyPanService = async (req, res) => {
  try {
    const { pan_number, shop_name, shop_address, state_name, district_name, pincode } = req.body;

    if (!pan_number || !shop_name || !shop_address || !state_name || !district_name || !pincode) {
      return res.status(400).json({ success: false, message: 'All fields are mandatory' });
    }
    if (!/^[A-Za-z]{5}[0-9]{4}[A-Za-z]{1}$/.test(String(pan_number))) {
      return res.status(400).json({
        success: false,
        message: 'Invalid PAN number. Must be 10 characters (e.g. ABCDE1234F)',
      });
    }
    if (!/^\d{6}$/.test(String(pincode))) {
      return res.status(400).json({ success: false, message: 'Pincode must be 6 digits' });
    }

    const creds = getEsevaCredentials();
    if (creds.error) {
      return res.status(500).json({ success: false, message: creds.error });
    }

    const { retailer, balance } = await getRetailerWithWallet(req.user.id);
    if (!retailer) {
      return res.status(404).json({ success: false, message: 'Retailer not found' });
    }

    // Do not create or charge for a second application while the latest one is
    // awaiting approval. A rejected/failed application can be submitted again.
    const previousApplication = await Transaction.findOne({
      userId: retailer._id,
      type: 'PAN_SERVICE',
    }).sort({ createdAt: -1 });
    if (previousApplication) {
      const previousStatus = `${previousApplication.status || ''} ${previousApplication.metadata?.eseva_status || ''}`.toUpperCase();
      if (!/REJECT|FAIL|CANCEL/.test(previousStatus)) {
        return res.status(409).json({
          success: false,
          message: previousApplication.metadata?.psa_id
            ? 'Your PSA ID has already been issued. You do not need to submit PAN Service again.'
            : 'Your PAN Service application is already submitted and under approval.',
          application_number: previousApplication.metadata?.application_number || null,
          status: previousApplication.metadata?.eseva_status || previousApplication.status,
        });
      }
    }

    // Ensure the agent is present under these same partner credentials before
    // asking the PAN API to authorize it. Use the PAN entered for this
    // application so the upsert and service request cannot disagree.
    const esevaRetailer = {
      ...retailer.toObject(),
      panNumber: String(pan_number).trim().toUpperCase(),
    };
    const agentSync = await syncEsevaAgent(esevaRetailer, { status: 'Approved' });
    if (!agentSync.success) {
      return res.status(400).json({
        success: false,
        error_code: agentSync.error_code,
        message: `eSevaTech agent registration failed: ${agentSync.message || 'Please check your retailer profile and try again.'}`,
        client_ip: agentSync.client_ip,
      });
    }

    const heldWallet = await holdFee(retailer, PAN_APPLICATION_FEE);
    if (!heldWallet) {
      return res.status(400).json({
        success: false,
        message: `Insufficient wallet balance. Required at least ₹${PAN_APPLICATION_FEE}.`,
        required_amount: PAN_APPLICATION_FEE,
        current_balance: balance,
      });
    }

    const data = {
      partner_unique_id: creds.partner_unique_id,
      secret_key: creds.secret_key,
      agent_unique_id: retailer.retailerId,
      pan_number: String(pan_number).toUpperCase(),
      shop_name,
      shop_address,
      state_name,
      district_name,
      pincode,
    };

    console.log(
      `[eSeva PAN Service] Submitting application for Agent: ${retailer.retailerId}, PAN: ${data.pan_number}`
    );

    const { response, result } = await postEsevaWithAgentSync({
      url: `${ESEVA_BASE_URL()}/apply_pan_service.php`,
      payload: data,
      retailer: esevaRetailer,
      logTag: '[eSeva PAN Service]',
    });
    console.log('[eSeva PAN Service] Response:', response.status, result);

    if (!result || !result.success) {
      await releaseFee(retailer, PAN_APPLICATION_FEE);
      return res.status(400).json({
        success: false,
        error_code: result?.error_code,
        message: isAgentNotFoundError(result)
          ? 'eSevaTech accepted the agent registration, but its PAN Service API still cannot authorize this retailer. Please confirm this Partner ID is enabled for PAN Service and ask eSevaTech to approve/link this agent under the same partner account.'
          : result?.message || 'Failed to submit PAN Service application',
        client_ip: result?.client_ip,
      });
    }

    // Fixed ₹107 charge is always debited from the Main Wallet on a successful
    // application — regardless of what the provider reports as final_amount.
    // The provider's figures are preserved in metadata for reference.
    const finalAmount = PAN_APPLICATION_FEE;
    const providerFinalAmount =
      Number(result.final_amount) > 0 ? Number(result.final_amount) : null;
    const netCommission = Number(result.net_commission);
    const applicationNumber = result.application_number;

    const impact = await applyWalletImpact({
      retailer,
      heldWallet,
      finalAmount,
      units: 1,
      transactionId: `PAN-SERVICE-${applicationNumber}`,
      type: 'PAN_SERVICE',
      status: 'SUCCESS',
      metadata: {
        apiProvider: 'eSevaTech',
        application_number: applicationNumber,
        agent_unique_id: result.agent_unique_id,
        pan_number: result.pan_number || data.pan_number,
        shop_name,
        shop_address,
        state_name,
        district_name,
        pincode,
        admin_fee: result.admin_fee,
        gst_amount: result.gst_amount,
        final_amount: finalAmount,
        provider_final_amount: providerFinalAmount,
        commission_amount: result.commission_amount,
        tds_amount: result.tds_amount,
        net_commission: netCommission,
        eseva_status: result.status,
        message: result.message,
        new_wallet_balance: result.new_wallet_balance,
      },
    });

    if (impact.error) {
      // Application was created at eSevaTech but local wallet debit failed
      return res.status(200).json({
        success: true,
        warning: impact.error,
        application_number: applicationNumber,
        final_amount: finalAmount,
        net_commission: netCommission,
        message:
          'Application submitted at eSevaTech, but wallet debit failed locally. Please top up your wallet and contact support.',
      });
    }

    return res.status(200).json({
      success: true,
      message: result.message || 'PAN Service application submitted successfully.',
      application_number: applicationNumber,
      admin_fee: result.admin_fee,
      gst_amount: result.gst_amount,
      final_amount: finalAmount,
      commission_amount: result.commission_amount,
      tds_amount: result.tds_amount,
      // What this retailer was actually credited, not the provider's figure.
      net_commission:
        impact.transaction.commissions.retailerEarned - impact.transaction.commissions.retailerTds,
      new_wallet_balance: impact.newBalance,
      status: result.status,
      transactionId: impact.transaction.transactionId,
    });
  } catch (error) {
    console.error('Error applying PAN Service:', error);
    return res.status(500).json({
      success: false,
      message: error.response?.data?.message || error.message || 'Internal server error',
    });
  }
};

/**
 * 2. Submit PAN Coupon request via eSevaTech
 * @route POST /api/pan/eseva/apply-coupon
 */
export const applyPanCoupon = async (req, res) => {
  try {
    const { psa_id, number_of_coupons, pan_agency_name } = req.body;

    if (!psa_id || !number_of_coupons) {
      return res
        .status(400)
        .json({ success: false, message: 'psa_id and number_of_coupons are mandatory' });
    }
    if (Number(number_of_coupons) < 1) {
      return res.status(400).json({ success: false, message: 'Minimum 1 coupon is required' });
    }

    const creds = getEsevaCredentials();
    if (creds.error) {
      return res.status(500).json({ success: false, message: creds.error });
    }

    const { retailer, balance } = await getRetailerWithWallet(req.user.id);
    if (!retailer) {
      return res.status(404).json({ success: false, message: 'Retailer not found' });
    }

    if (!Number.isInteger(Number(number_of_coupons))) {
      return res.status(400).json({ success: false, message: 'Number of coupons must be a whole number' });
    }
    const heldWallet = await holdFee(retailer, PAN_APPLICATION_FEE * Number(number_of_coupons));
    if (!heldWallet) {
      return res.status(400).json({
        success: false,
        message: `Insufficient wallet balance. Required at least ₹${PAN_APPLICATION_FEE * Number(number_of_coupons)}.`,
        required_amount: PAN_APPLICATION_FEE * Number(number_of_coupons),
        current_balance: balance,
      });
    }

    const data = {
      partner_unique_id: creds.partner_unique_id,
      agent_unique_id: retailer.retailerId,
      secret_key: creds.secret_key,
      psa_id,
      pan_agency_name: pan_agency_name || 'UTIITSL',
      number_of_coupons: Number(number_of_coupons),
    };

    console.log(
      `[eSeva PAN Coupon] Submitting coupon request for Agent: ${retailer.retailerId}, PSA: ${psa_id}, Qty: ${data.number_of_coupons}`
    );

    const { response, result } = await postEsevaWithAgentSync({
      url: `${ESEVA_BASE_URL()}/apply_pan_coupon.php`,
      payload: data,
      retailer,
      logTag: '[eSeva PAN Coupon]',
    });
    console.log('[eSeva PAN Coupon] Response:', response.status, result);

    if (!result || !result.success) {
      await releaseFee(retailer, PAN_APPLICATION_FEE * Number(number_of_coupons));
      return res.status(400).json({
        success: false,
        message: result?.message || 'Failed to submit PAN Coupon request',
      });
    }

    // Fixed ₹107 per coupon is always debited from the Main Wallet on a
    // successful purchase — regardless of what the provider reports as
    // final_amount. The provider's figures are preserved in metadata.
    const finalAmount = PAN_APPLICATION_FEE * Number(number_of_coupons);
    const providerFinalAmount =
      Number(result.final_amount) > 0 ? Number(result.final_amount) : null;
    const netCommission = Number(result.net_commission);
    const applicationNumber = result.application_number;

    const impact = await applyWalletImpact({
      retailer,
      heldWallet,
      finalAmount,
      units: Number(number_of_coupons),
      transactionId: `PAN-COUPON-${applicationNumber}`,
      type: 'PAN_COUPON',
      status: 'SUCCESS',
      metadata: {
        apiProvider: 'eSevaTech',
        application_number: applicationNumber,
        agent_unique_id: result.agent_unique_id,
        psa_id,
        pan_agency_name: result.pan_agency_name || data.pan_agency_name,
        number_of_coupons: result.number_of_coupons || data.number_of_coupons,
        admin_fee: result.admin_fee,
        gst_amount: result.gst_amount,
        final_amount: finalAmount,
        provider_final_amount: providerFinalAmount,
        commission_amount: result.commission_amount,
        tds_amount: result.tds_amount,
        net_commission: netCommission,
        eseva_status: result.status,
        message: result.message,
        new_wallet_balance: result.new_wallet_balance,
      },
    });

    if (impact.error) {
      return res.status(200).json({
        success: true,
        warning: impact.error,
        application_number: applicationNumber,
        final_amount: finalAmount,
        net_commission: netCommission,
        message:
          'Coupon request submitted at eSevaTech, but wallet debit failed locally. Please top up your wallet and contact support.',
      });
    }

    return res.status(200).json({
      success: true,
      message: result.message || 'PAN Coupon request submitted successfully.',
      application_number: applicationNumber,
      number_of_coupons: result.number_of_coupons || data.number_of_coupons,
      psa_id,
      admin_fee: result.admin_fee,
      gst_amount: result.gst_amount,
      final_amount: finalAmount,
      commission_amount: result.commission_amount,
      tds_amount: result.tds_amount,
      // What this retailer was actually credited, not the provider's figure.
      net_commission:
        impact.transaction.commissions.retailerEarned - impact.transaction.commissions.retailerTds,
      new_wallet_balance: impact.newBalance,
      status: result.status,
      transactionId: impact.transaction.transactionId,
    });
  } catch (error) {
    console.error('Error applying PAN Coupon:', error);
    return res.status(500).json({
      success: false,
      message: error.response?.data?.message || error.message || 'Internal server error',
    });
  }
};

/**
 * 3. Check PAN Service application status via eSevaTech
 * @route POST /api/pan/eseva/service-status
 */
export const getPanServiceStatus = async (req, res) => {
  try {
    const { application_number } = req.body;

    if (!application_number) {
      return res.status(400).json({ success: false, message: 'application_number is required' });
    }

    const creds = getEsevaCredentials();
    if (creds.error) {
      return res.status(500).json({ success: false, message: creds.error });
    }

    const retailer = await Retailer.findById(req.user.id);
    if (!retailer) {
      return res.status(404).json({ success: false, message: 'Retailer not found' });
    }

    const data = {
      partner_unique_id: creds.partner_unique_id,
      secret_key: creds.secret_key,
      agent_unique_id: retailer.retailerId,
      application_number: Number(application_number),
    };

    const { response, result } = await postEsevaWithAgentSync({
      url: `${ESEVA_BASE_URL()}/service-status.php`,
      payload: data,
      retailer,
      logTag: '[eSeva PAN Service Status]',
    });
    console.log('[eSeva PAN Service Status] Response:', response.status, result);

    if (!result || !result.success) {
      return res.status(400).json({
        success: false,
        message: result?.message || 'Failed to fetch PAN Service status',
      });
    }

    // Sync status into the stored transaction if it exists
    const transaction = await Transaction.findOne({
      userId: retailer._id,
      type: 'PAN_SERVICE',
      'metadata.application_number': Number(application_number),
    });

    if (transaction) {
      transaction.status = mapEsevaStatus(result.status) || transaction.status;
      transaction.metadata = {
        ...transaction.metadata,
        eseva_status: result.status,
        public_remarks: result.public_remarks,
        psa_id: result.psa_id || transaction.metadata?.psa_id || null,
        last_status_check: new Date().toISOString(),
      };
      transaction.markModified('metadata');
      await transaction.save();
    }

    return res.status(200).json({
      success: true,
      service_type: result.service_type,
      application_number: result.application_number,
      status: result.status,
      public_remarks: result.public_remarks,
      psa_id: result.psa_id || null,
      pan_number: result.pan_number,
      shop_name: result.shop_name,
      final_amount: result.final_amount,
      created_at: result.created_at,
      updated_at: result.updated_at,
    });
  } catch (error) {
    console.error('Error checking PAN Service status:', error);
    return res.status(500).json({
      success: false,
      message: error.response?.data?.message || error.message || 'Internal server error',
    });
  }
};

/**
 * 4. Check PAN Coupon application status via eSevaTech
 * @route POST /api/pan/eseva/coupon-status
 */
export const getPanCouponStatus = async (req, res) => {
  try {
    const { application_number } = req.body;

    if (!application_number) {
      return res.status(400).json({ success: false, message: 'application_number is required' });
    }

    const creds = getEsevaCredentials();
    if (creds.error) {
      return res.status(500).json({ success: false, message: creds.error });
    }

    const retailer = await Retailer.findById(req.user.id);
    if (!retailer) {
      return res.status(404).json({ success: false, message: 'Retailer not found' });
    }

    const data = {
      partner_unique_id: creds.partner_unique_id,
      secret_key: creds.secret_key,
      agent_unique_id: retailer.retailerId,
      application_number: Number(application_number),
    };

    const { response, result } = await postEsevaWithAgentSync({
      url: `${ESEVA_BASE_URL()}/coupon-status.php`,
      payload: data,
      retailer,
      logTag: '[eSeva PAN Coupon Status]',
    });
    console.log('[eSeva PAN Coupon Status] Response:', response.status, result);

    if (!result || !result.success) {
      return res.status(400).json({
        success: false,
        message: result?.message || 'Failed to fetch PAN Coupon status',
      });
    }

    const transaction = await Transaction.findOne({
      userId: retailer._id,
      type: 'PAN_COUPON',
      'metadata.application_number': Number(application_number),
    });

    if (transaction) {
      transaction.status = mapEsevaStatus(result.status) || transaction.status;
      transaction.metadata = {
        ...transaction.metadata,
        eseva_status: result.status,
        public_remarks: result.public_remarks,
        psa_id: result.psa_id || transaction.metadata?.psa_id || null,
        last_status_check: new Date().toISOString(),
      };
      transaction.markModified('metadata');
      await transaction.save();
    }

    return res.status(200).json({
      success: true,
      service_type: result.service_type,
      application_number: result.application_number,
      status: result.status,
      public_remarks: result.public_remarks,
      psa_id: result.psa_id || null,
      pan_agency_name: result.pan_agency_name,
      number_of_coupons: result.number_of_coupons,
      final_amount: result.final_amount,
      created_at: result.created_at,
      updated_at: result.updated_at,
    });
  } catch (error) {
    console.error('Error checking PAN Coupon status:', error);
    return res.status(500).json({
      success: false,
      message: error.response?.data?.message || error.message || 'Internal server error',
    });
  }
};

/**
 * 5. Get retailer's eSevaTech PAN history (PAN_SERVICE + PAN_COUPON)
 * @route GET /api/pan/eseva/history
 */
export const getEsevaPanHistory = async (req, res) => {
  try {
    const transactions = await Transaction.find({
      userId: req.user.id,
      type: { $in: ['PAN_SERVICE', 'PAN_COUPON'] },
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      transactions,
      data: transactions, // every other list endpoint uses `data`
    });
  } catch (error) {
    console.error('Error fetching eSeva PAN history:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * 6. Get the retailer's latest eSevaTech PSA ID (autofills the coupon form).
 * PSA ID is pulled from the most recent approved PAN_SERVICE whose metadata
 * has a psa_id synced back from the eSevaTech status check.
 * @route GET /api/pan/eseva/my-psa
 */
export const getMyEsevaPsaId = async (req, res) => {
  try {
    const txn = await Transaction.findOne({
      userId: req.user.id,
      type: 'PAN_SERVICE',
      'metadata.psa_id': { $exists: true, $ne: null, $ne: '' },
    }).sort({ createdAt: -1 });

    const psa_id = txn?.metadata?.psa_id || null;

    return res.status(200).json({
      success: true,
      psa_id,
      status: txn?.status || null,
      application_number: txn?.metadata?.application_number || null,
    });
  } catch (error) {
    console.error('Error fetching eSeva PSA ID:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};
