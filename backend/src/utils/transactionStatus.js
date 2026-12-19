import mongoose from 'mongoose';
import Transaction from '../models/transaction.model.js';
import AepsWallet from '../models/aepsWallet.model.js';
import {
  applyAepsDepositSuccess,
  applyAepsWithdrawalSuccess,
  queryAepsDepositStatus,
  queryAepsTransactionStatus,
  resolveTransaction,
} from './wallet.util.js';
import { inspectIcchhamatiTransaction } from '../controllers/adminIcchhamati.controller.js';
import { creditTradeInflow } from './upiCashWithdrawal.js';

const OPEN = new Set(['PENDING', 'PROCESSING']);

const refundPaysprintDepositOnce = async (txn, message) => {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const refundId = `REF-${txn.transactionId}`;
    const alreadyRefunded = await Transaction.findOne({ transactionId: refundId }).session(session);
    const claimed = await Transaction.findOneAndUpdate(
      { _id: txn._id, status: { $in: [...OPEN] } },
      { $set: { status: 'FAILED', 'metadata.reconciledStatus': 'FAILED', 'metadata.apiMessage': message, 'metadata.refundStatus': 'COMPLETED' } },
      { new: true, session }
    );
    if (!claimed) {
      await session.commitTransaction();
      return;
    }
    if (!alreadyRefunded) {
      const amount = Math.abs(Number(txn.amount) || 0);
      await AepsWallet.findOneAndUpdate(
        { userId: txn.userId, userModel: 'Retailer' },
        { $inc: { balance: amount } },
        { upsert: true, session }
      );
      await Transaction.create([{
        transactionId: refundId,
        userId: txn.userId,
        type: 'AEPS_DEPOSIT_REFUND',
        amount,
        status: 'SUCCESS',
        metadata: { provider: 'paysprint', originalTxn: txn.transactionId, note: 'Refund for failed Cash Deposit after status check' },
      }], { session });
    }
    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

/**
 * Icchhamati does not expose an AEPS enquiry by our transaction id. Use its
 * account statement, matching service, exact amount, and a narrow time window.
 * No statement match is inconclusive and must leave the transaction open.
 */
export const reconcileIcchhamatiAepsFromStatement = async (txn, statementCache = new Map()) => {
  if (!OPEN.has(txn.status) || txn.metadata?.provider !== 'icchhamati') return txn.status;
  if (!['AEPS_WITHDRAWAL', 'AEPS_DEPOSIT', 'AADHAAR_PAY'].includes(txn.type)) return txn.status;

  const checked = await inspectIcchhamatiTransaction(txn, statementCache);
  const status = checked.status;
  const now = new Date();

  if (status === 'SUCCESS' && checked.principal) {
    const details = {
      transactionId: txn._id,
      userId: txn.userId,
      amount: txn.amount,
      message: 'Confirmed on Icchhamati wallet statement.',
    };
    if (txn.type === 'AEPS_WITHDRAWAL') {
      await applyAepsWithdrawalSuccess({ ...details, retailerWallet: AepsWallet });
    } else if (txn.type === 'AEPS_DEPOSIT') {
      await applyAepsDepositSuccess({
        ...details,
        retailerWallet: AepsWallet,
        distributorWallet: AepsWallet,
      });
    } else {
      await creditTradeInflow({ ...details, retailerGross: 0 });
    }
  } else if (status === 'FAILED' && checked.refund) {
    if (txn.type === 'AEPS_DEPOSIT') {
      await resolveTransaction(txn.transactionId, 'FAILED', 'Icchhamati statement shows a transaction reversal.', 'AEPS');
    } else {
      await Transaction.updateOne(
        { _id: txn._id, status: { $in: [...OPEN] } },
        {
          $set: {
            status: 'FAILED',
            'metadata.gatewayMessage': 'Icchhamati statement shows a transaction reversal.',
            'metadata.reconciledStatus': 'FAILED',
          },
        }
      );
    }
  }

  await Transaction.updateOne(
    { _id: txn._id },
    {
      $set: {
        'metadata.lastStatusCheckedAt': now,
        ...(status === 'SUCCESS' && checked.principal?.ref
          ? { 'metadata.icchhamatiStatementRef': String(checked.principal.ref) }
          : {}),
      },
    }
  );
  return (await Transaction.findById(txn._id).select('status')).status;
};

/** Current provider check result for a single retailer-owned open transaction. */
export const checkTransactionStatus = async (txn) => {
  if (!OPEN.has(txn.status)) return { status: txn.status, checked: false, supported: true };
  let status = txn.status;

  if (txn.type === 'AEPS_WITHDRAWAL') {
    if (txn.metadata?.provider === 'icchhamati') {
      status = await reconcileIcchhamatiAepsFromStatement(txn);
    } else if (txn.metadata?.provider === 'paysprint') {
      const result = await queryAepsTransactionStatus(txn.transactionId);
      if (result.status === 'SUCCESS') {
        await applyAepsWithdrawalSuccess({
          transactionId: txn._id,
          userId: txn.userId,
          amount: txn.amount,
          providerRef: txn.metadata?.paysprintRef || result.data?.ackno || result.data?.bankrrn || undefined,
          retailerWallet: AepsWallet,
          message: result.data?.message || 'Cash withdrawal successful',
        });
      } else if (result.status === 'FAILED') {
        await Transaction.updateOne(
          { _id: txn._id, status: { $in: [...OPEN] } },
          { $set: { status: 'FAILED', 'metadata.reconciledStatus': 'FAILED', 'metadata.apiMessage': result.data?.message || 'AEPS status enquiry returned FAILED.' } }
        );
      }
      status = (await Transaction.findById(txn._id).select('status')).status;
    } else return { status, checked: false, supported: false, message: 'No status enquiry is configured for this provider.' };
  } else if (txn.type === 'AEPS_DEPOSIT') {
    if (txn.metadata?.provider === 'icchhamati') {
      status = await reconcileIcchhamatiAepsFromStatement(txn);
    } else if (txn.metadata?.provider === 'paysprint') {
      const result = await queryAepsDepositStatus(txn.transactionId);
      if (result.status === 'SUCCESS') {
        await applyAepsDepositSuccess({
          transactionId: txn._id,
          userId: txn.userId,
          amount: txn.amount,
          providerRef: txn.metadata?.paysprintRef || result.data?.ackno || result.data?.bankrrn || undefined,
          message: result.data?.message || 'Cash deposit successful',
          retailerWallet: AepsWallet,
        });
      } else if (result.status === 'FAILED') {
        await refundPaysprintDepositOnce(txn, result.data?.message || 'Cash deposit failed; amount refunded.');
      }
      status = (await Transaction.findById(txn._id).select('status')).status;
    } else return { status, checked: false, supported: false, message: 'No status enquiry is configured for this provider.' };
  } else if (txn.type === 'AADHAAR_PAY' && txn.metadata?.provider === 'icchhamati') {
    status = await reconcileIcchhamatiAepsFromStatement(txn);
  } else if (txn.type === 'MATM' && txn.metadata?.provider === 'paysprint') {
    const { paySprintMatmStatusQuery } = await import('./paysprint.util.js');
    const query = await paySprintMatmStatusQuery({ reference: txn.transactionId });
    if (query?.status === true) {
      const { settleMatmWithdrawal } = await import('../controllers/paysprintMatm.controller.js');
      await settleMatmWithdrawal(txn, query);
    }
    status = (await Transaction.findById(txn._id).select('status')).status;
  } else if (txn.type === 'MATM') {
    return { status, checked: false, supported: false, message: 'Icchhamati does not provide a Micro ATM status enquiry.' };
  } else if (txn.type === 'DMT' || txn.type === 'AEPS_SETTLEMENT') {
    if (txn.metadata?.provider === 'ICCHHAMATI' || txn.metadata?.provider === 'icchhamati') {
      const { reconcileIcchhamatiPayout } = await import('./icchhamatiPayout.js');
      await reconcileIcchhamatiPayout(txn);
    } else if (txn.type === 'AEPS_SETTLEMENT' && txn.metadata?.provider === 'paysprint') {
      const { reconcilePaysprintPayout } = await import('./paysprintPayout.js');
      await reconcilePaysprintPayout(txn);
    } else return { status, checked: false, supported: false, message: 'No status enquiry is configured for this payment.' };
    status = (await Transaction.findById(txn._id).select('status')).status;
  } else if (txn.type === 'RECHARGE' || txn.type === 'BILL_PAYMENT') {
    const { fetchRechargeStatus } = await import('./icchhamati.util.js');
    const providerRef = txn.metadata?.orderId || txn.metadata?.operatorTxnId || txn.transactionId;
    const result = await fetchRechargeStatus(providerRef, txn);
    if (result.finalStatus !== 'PROCESSING') {
      await resolveTransaction(txn.transactionId, result.finalStatus, 'Updated from provider status enquiry.', 'MAIN');
    }
    status = (await Transaction.findById(txn._id).select('status')).status;
  } else if (txn.type === 'UPI_CASH_WITHDRAWAL') {
    const { syncUpiCashWithdrawal } = await import('./upiCashWithdrawal.js');
    status = (await syncUpiCashWithdrawal(txn))?.status || txn.status;
  } else if (txn.type === 'PG_COLLECTION') {
    const { syncCollectionTransaction } = await import('../controllers/collect.controller.js');
    status = (await syncCollectionTransaction(txn)).transaction?.status || txn.status;
  } else {
    return { status, checked: false, supported: false, message: 'This payment type has no provider status enquiry configured.' };
  }

  return { status, checked: true, supported: true };
};
