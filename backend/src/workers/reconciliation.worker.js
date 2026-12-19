import cron from 'node-cron';
import Transaction from '../models/transaction.model.js';
import {
  resolveTransaction,
  applyAepsWithdrawalSuccess,
  applyAepsDepositSuccess,
  queryAepsTransactionStatus,
  queryAepsDepositStatus,
  updateWalletAtomically,
} from '../utils/wallet.util.js';
import { fetchRechargeStatus } from '../utils/icchhamati.util.js';
import { reconcileIcchhamatiPayout } from '../utils/icchhamatiPayout.js';
import { reconcilePaysprintPayout } from '../utils/paysprintPayout.js';
import { syncCollectionTransaction } from '../controllers/collect.controller.js';
import { syncUpiCashWithdrawal } from '../utils/upiCashWithdrawal.js';
import { reconcileIcchhamatiAepsFromStatement } from '../utils/transactionStatus.js';
import { checkTransactionStatus } from '../utils/transactionStatus.js';
import AepsWallet from '../models/aepsWallet.model.js';

const isPaysprintRow = (txn) => txn.metadata?.provider === 'paysprint';

/**
 * Resolves a stuck AEPS_WITHDRAWAL transaction against the AEPS status query
 * endpoint. The gateway's original response was ambiguous (bank acknowledged
 * but reported failure), so the bank is the source of truth here.
 *
 * - SUCCESS  -> credit wallets (idempotent — cannot double-credit)
 * - FAILED   -> finalize FAILED (nothing was locked, so no refund)
 * - PROCESSING / query error -> leave PROCESSING for the next run
 *
 * Returns a human-readable result string for the cron log.
 */
const resolveAepsWithdrawal = async (txn) => {
  // Only PaySprint's own rows are asked of PaySprint: it has never heard of an
  // Icchhamati withdrawal and would answer "not found", which reads as FAILED.
  // Icchhamati's doAeps takes no client reference to look one up by, so those
  // wait for an admin.
  if (!isPaysprintRow(txn)) {
    return `AEPS withdrawal ${txn.transactionId} is not PaySprint's; left PROCESSING for manual review.`;
  }
  const reconciled = await queryAepsTransactionStatus(txn.transactionId);

  if (reconciled.status === 'SUCCESS') {
    const paysprintRef =
      txn.metadata?.paysprintRef || reconciled.data?.ackno || reconciled.data?.bankrrn || undefined;
    const credited = await applyAepsWithdrawalSuccess({
      transactionId: txn._id,
      userId: txn.userId,
      amount: txn.amount,
      providerRef: paysprintRef,
      retailerWallet: AepsWallet,
      message: reconciled.data?.message || 'Cash withdrawal successful',
    });
    return credited
      ? `AEPS withdrawal ${txn.transactionId} resolved as SUCCESS — bank debited, wallets credited.`
      : `AEPS withdrawal ${txn.transactionId} already resolved; skipped.`;
  }

  if (reconciled.status === 'FAILED') {
    const reconciledData = reconciled.data || {};
    const updated = await Transaction.findOneAndUpdate(
      { _id: txn._id, status: 'PROCESSING' },
      {
        $set: {
          status: 'FAILED',
          metadata: {
            ...(txn.metadata || {}),
            reconciledAt: new Date().toISOString(),
            reconciledStatus: 'FAILED',
            apiMessage:
              reconciledData.message || 'Resolved by reconciliation cron. AEPS status: FAILED',
            ...(reconciledData.ackno ? { ackno: reconciledData.ackno } : {}),
            ...(reconciledData.bankrrn ? { bankrrn: reconciledData.bankrrn } : {}),
          },
        },
      }
    );
    return updated
      ? `AEPS withdrawal ${txn.transactionId} resolved as FAILED by AEPS status query.`
      : `AEPS withdrawal ${txn.transactionId} already resolved; skipped.`;
  }

  return `AEPS withdrawal ${txn.transactionId} still in process; keeping PROCESSING.`;
};

/**
 * Resolves a stuck AEPS_DEPOSIT transaction against the NSDL Cash Deposit
 * Status Query endpoint. The original gateway response was ambiguous (bank
 * acknowledged but reported failure), so the bank is the source of truth.
 *
 * - SUCCESS  -> finalize SUCCESS (amount already deducted, nothing to credit)
 * - FAILED   -> refund the deducted amount back to the PaySprint AEPS wallet + finalize FAILED
 * - PROCESSING / query error -> leave PROCESSING for the next run
 *
 * Returns a human-readable result string for the cron log.
 */
const resolveAepsDeposit = async (txn) => {
  // Same rule: a FAILED from PaySprint for an Icchhamati deposit would refund
  // it into the PaySprint AEPS wallet.
  if (!isPaysprintRow(txn)) {
    return `AEPS deposit ${txn.transactionId} is not PaySprint's; left PROCESSING for manual review.`;
  }
  const reconciled = await queryAepsDepositStatus(txn.transactionId);

  if (reconciled.status === 'SUCCESS') {
    const reconciledData = reconciled.data || {};
    const credited = await applyAepsDepositSuccess({
      transactionId: txn._id,
      userId: txn.userId,
      amount: txn.amount,
      providerRef:
        txn.metadata?.paysprintRef || reconciledData.ackno || reconciledData.bankrrn || undefined,
      message: reconciledData.message || 'Resolved by reconciliation cron. Cash deposit status: SUCCESS',
      retailerWallet: AepsWallet,
    });
    if (credited) {
      return `AEPS deposit ${txn.transactionId} resolved as SUCCESS — customer bank credited, deposit commission credited.`;
    }
    const updated = await Transaction.findOneAndUpdate(
      { _id: txn._id, status: 'PROCESSING' },
      {
        $set: {
          status: 'SUCCESS',
          metadata: {
            ...(txn.metadata || {}),
            reconciledAt: new Date().toISOString(),
            reconciledStatus: 'SUCCESS',
            apiMessage:
              reconciledData.message ||
              'Resolved by reconciliation cron. Cash deposit status: SUCCESS',
            ...(reconciledData.ackno ? { ackno: reconciledData.ackno } : {}),
            ...(reconciledData.bankrrn ? { bankrrn: reconciledData.bankrrn } : {}),
          },
        },
      }
    );
    return updated
      ? `AEPS deposit ${txn.transactionId} resolved as SUCCESS — customer bank credited, amount already deducted.`
      : `AEPS deposit ${txn.transactionId} already resolved; skipped.`;
  }

  if (reconciled.status === 'FAILED') {
    const refundAmount = Math.abs(Number(txn.amount));
    await updateWalletAtomically(txn.userId, 'AEPS', refundAmount, {
      transactionId: `REF-${txn.transactionId}`,
      userId: txn.userId,
      type: 'AEPS_DEPOSIT_REFUND',
      amount: refundAmount,
      status: 'SUCCESS',
      metadata: {
        provider: 'paysprint',
        originalTxn: txn.transactionId,
        note: 'Refund for failed Cash Deposit (reconciliation)',
      },
    });

    const reconciledData = reconciled.data || {};
    const updated = await Transaction.findOneAndUpdate(
      { _id: txn._id, status: 'PROCESSING' },
      {
        $set: {
          status: 'FAILED',
          metadata: {
            ...(txn.metadata || {}),
            reconciledAt: new Date().toISOString(),
            reconciledStatus: 'FAILED',
            apiMessage:
              reconciledData.message ||
              'Resolved by reconciliation cron. Cash deposit status: FAILED',
            ...(reconciledData.ackno ? { ackno: reconciledData.ackno } : {}),
            ...(reconciledData.bankrrn ? { bankrrn: reconciledData.bankrrn } : {}),
          },
        },
      }
    );
    return updated
      ? `AEPS deposit ${txn.transactionId} resolved as FAILED — amount refunded to PaySprint AEPS wallet.`
      : `AEPS deposit ${txn.transactionId} already resolved; skipped.`;
  }

  return `AEPS deposit ${txn.transactionId} still in process; keeping PROCESSING.`;
};

/**
 * The main Reconciliation Job
 * Runs every 5 minutes
 */
/** Payouts younger than this are checked every minute; older ones ride the 5-minute pass below. */
const PAYOUT_FAST_WATCH_MS = 24 * 60 * 60 * 1000;
let pendingReconciliationRunning = false;

/**
 * Icchhamati sends no callback for a payout, so the listing is the only way a
 * cancelled or settled DMT reaches us. The 5-minute pass skips anything under
 * 5 minutes old, which left a payout the provider had already failed showing
 * pending (and its money held) for up to 10 minutes. Recent ones are asked
 * every minute instead. Overlap with the 5-minute pass is safe:
 * resolveTransaction only moves a PROCESSING row once.
 */
export const reconcileRecentPayouts = async () => {
  const payouts = await Transaction.find({
    status: 'PROCESSING',
    type: { $in: ['DMT', 'AEPS_SETTLEMENT'] },
    'metadata.provider': 'ICCHHAMATI',
    createdAt: { $gt: new Date(Date.now() - PAYOUT_FAST_WATCH_MS), $lt: new Date(Date.now() - 30 * 1000) },
  });
  for (const txn of payouts) {
    try {
      const { finalStatus } = await reconcileIcchhamatiPayout(txn);
      if (finalStatus !== 'PROCESSING') console.log(`CRON: ${txn.type} ${txn.transactionId} resolved as ${finalStatus}`);
    } catch (error) {
      console.error(`CRON: Payout reconciliation failed for ${txn.transactionId}:`, error.message);
    }
  }
};

export const startReconciliationWorker = () => {
  console.log('CRON: Transaction Reconciliation Worker started.');

  cron.schedule('* * * * *', () =>
    reconcileRecentPayouts().catch((error) => console.error('CRON Error during payout check:', error))
  );

  cron.schedule('*/5 * * * *', async () => {
    if (pendingReconciliationRunning) return;
    pendingReconciliationRunning = true;
    console.log('CRON: Running pending transactions check...');

    try {
      // Find transactions stuck in PROCESSING for more than 5 minutes
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);

      const stuckTransactions = await Transaction.find({
        status: { $in: ['PENDING', 'PROCESSING'] },
        createdAt: { $lt: fiveMinutesAgo },
      })
        .sort({ createdAt: 1 })
        .limit(500);

      if (stuckTransactions.length === 0) {
        return;
      }

      console.log(`CRON: Found ${stuckTransactions.length} stuck transaction(s). Resolving...`);
      const statementCache = new Map();

      for (const txn of stuckTransactions) {
        let finalStatus = 'PROCESSING';

        // AEPS transactions are reconciled against the AEPS status
        // query endpoint — never auto-FAILED/refunded here. Auto-FAILING
        // an AEPS withdrawal would wrongly refund money the bank may
        // have actually debited. AEPS_WITHDRAWAL and AEPS_DEPOSIT are
        // fully wired; the remaining AEPS types have no reconciler and
        // are skipped so they are never auto-finalized incorrectly.
        const AEPS_TYPES = [
          'AEPS_WITHDRAWAL',
          'AEPS_DEPOSIT',
          'AEPS_DEPOSIT_REFUND',
          'AEPSTOMAIN',
          'AEPS_SETTLEMENT',
        ];

        // Money that has left our wallet on an outward rail with no status
        // endpoint behind it. Auto-failing one of these refunds a retailer for a
        // transfer that may already have landed, so they are never resolved here.
        // An unresolved Aadhaar Pay is an inflow nothing was debited for, so the
        // default's "refund" would hand the retailer money they never paid.
        // A Micro ATM withdrawal the provider did not confirm: the customer's
        // card may have been debited and the cash handed over, so it waits for
        // an admin rather than being "refunded" money that was never debited.
        // DIRECT_PAYOUT (PaySprint, removed) left nothing pending; any straggler waits too.
        const NO_RECONCILER_TYPES = ['DMT', 'AADHAAR_PAY', 'MATM', 'DIRECT_PAYOUT'];

        // Icchhamati publishes AEPS money movements on its wallet statement.
        // Match exact service, amount and a narrow time window before crediting.
        if (['AEPS_WITHDRAWAL', 'AEPS_DEPOSIT', 'AADHAAR_PAY'].includes(txn.type) && txn.metadata?.provider === 'icchhamati') {
          try {
            const resolved = await reconcileIcchhamatiAepsFromStatement(txn, statementCache);
            console.log(`CRON: Icchhamati AEPS ${txn.transactionId} is ${resolved}.`);
          } catch (error) {
            console.error(`CRON: Icchhamati AEPS statement check failed for ${txn.transactionId}:`, error.message);
          }
          continue;
        }

        if (txn.type === 'MATM' && txn.metadata?.provider === 'paysprint') {
          try {
            const result = await checkTransactionStatus(txn);
            console.log(`CRON: PaySprint MATM ${txn.transactionId} is ${result.status}.`);
          } catch (error) {
            console.error(`CRON: PaySprint MATM status check failed for ${txn.transactionId}:`, error.message);
          }
          continue;
        }

        // DMT and Trade wallet settlement paid by Icchhamati's /beneficiary-payout:
        // the payout listing is their status. Only a definite SUCCESS / FAILED
        // moves one; a payout the listing still shows pending stays held.
        if (['AEPS_SETTLEMENT', 'DMT'].includes(txn.type) && txn.metadata?.provider === 'ICCHHAMATI') {
          try {
            const { finalStatus: payoutStatus } = await reconcileIcchhamatiPayout(txn);
            if (payoutStatus !== 'PROCESSING') {
              console.log(`CRON: ${txn.type} ${txn.transactionId} resolved as ${payoutStatus}`);
            }
          } catch (error) {
            console.error(`CRON: Payout reconciliation failed for ${txn.transactionId}:`, error.message);
          }
          continue;
        }

        // PaySprint settlement of the PaySprint AEPS wallet: PaySprint's payout
        // status enquiry decides; FAILED refunds the PaySprint AEPS wallet.
        if (txn.type === 'AEPS_SETTLEMENT' && isPaysprintRow(txn)) {
          try {
            const { finalStatus: payoutStatus } = await reconcilePaysprintPayout(txn);
            if (payoutStatus !== 'PROCESSING') {
              console.log(`CRON: PaySprint settlement ${txn.transactionId} resolved as ${payoutStatus}`);
            }
          } catch (error) {
            console.error(`CRON: PaySprint settlement check failed for ${txn.transactionId}:`, error.message);
          }
          continue;
        }

        if (AEPS_TYPES.includes(txn.type)) {
          try {
            if (txn.type === 'AEPS_WITHDRAWAL') {
              console.log(`CRON: ${await resolveAepsWithdrawal(txn)}`);
            } else if (txn.type === 'AEPS_DEPOSIT') {
              console.log(`CRON: ${await resolveAepsDeposit(txn)}`);
            } else {
              console.log(
                `CRON: Skipping AEPS transaction ${txn.transactionId} (${txn.type}) — no reconciler wired yet.`
              );
            }
          } catch (error) {
            console.error(
              `CRON: AEPS reconciliation failed for ${txn.transactionId}:`,
              error.message
            );
          }
          continue;
        }

        if (txn.type === 'UPI_CASH_WITHDRAWAL') {
          // An inflow: only a confirmed SUCCESS credits, a confirmed FAILED closes it,
          // and anything else waits for the next pass. Never the default auto-FAIL.
          try {
            const synced = await syncUpiCashWithdrawal(txn);
            console.log(`CRON: UPI cash withdrawal ${txn.transactionId} is ${synced?.status}.`);
          } catch (error) {
            console.error(`CRON: UPI cash withdrawal sync failed for ${txn.transactionId}:`, error.message);
          }
          continue;
        }

        if (txn.type === 'PG_COLLECTION') {
          // A payment link is only settled while the retailer has the Collect
          // page open — on the gateway's redirect back, or by the poll that runs
          // beside it. Close the tab and a customer's payment was never credited
          // to anyone. /api/pg/verify answers for our own reference id, so it is
          // asked here instead.
          //
          // This is an inflow: nothing is locked and nothing is refunded, so a
          // non-answer costs only another pass. Only a confirmed SUCCESS credits,
          // and it is never auto-FAILED — marking a paid order failed would lose
          // the retailer their money, which falling through to the default below
          // used to risk.
          try {
            const { transaction } = await syncCollectionTransaction(txn);
            console.log(`CRON: Collection ${txn.transactionId} is ${transaction.status}.`);
          } catch (error) {
            console.error(
              `CRON: Collection reconciliation failed for ${txn.transactionId}:`,
              error.message
            );
          }
          continue;
        } else if (txn.type === 'RECHARGE' || txn.type === 'BILL_PAYMENT') {
          // A recharge can sit pending well past five minutes. Falling through to
          // the default below would refund the retailer for a recharge the
          // operator still goes on to deliver, so ask the provider instead.
          const providerTxnId = txn.metadata?.orderId || txn.metadata?.operatorTxnId || txn.transactionId;
          finalStatus = (await fetchRechargeStatus(providerTxnId, txn)).finalStatus;
        } else if (NO_RECONCILER_TYPES.includes(txn.type)) {
          // The provider publishes no status endpoint for these, and the default
          // below would auto-FAIL them — refunding a retailer for a transfer that
          // has already reached the beneficiary, or for a payment the customer
          // made. They stay PROCESSING until they are settled by hand.
          console.log(
            `CRON: Skipping ${txn.transactionId} (${txn.type}) — no reconciler wired yet.`
          );
          continue;
        } else {
          // A missing provider checker is not proof of failure. Leave the row
          // open and visible for an operator instead of refunding blindly.
          console.log(`CRON: Skipping ${txn.transactionId} (${txn.type}) — no reconciler wired yet.`);
          continue;
        }

        if (finalStatus !== 'PROCESSING') {
          console.log(`CRON: Resolving ${txn.transactionId} as ${finalStatus}`);
          // Resolves and safely refunds if FAILED
          await resolveTransaction(
            txn.transactionId,
            finalStatus,
            `Resolved by reconciliation cron. API returned: ${finalStatus}`,
            'MAIN' // Note: Ensure the correct wallet type (MAIN/AEPS) based on txn type in full implementation
          );
        }
      }
    } catch (error) {
      console.error('CRON Error during reconciliation:', error);
    } finally {
      pendingReconciliationRunning = false;
    }
  });
};
