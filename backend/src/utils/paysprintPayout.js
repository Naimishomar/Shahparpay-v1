import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';
import Transaction from '../models/transaction.model.js';
import { generatePaySprintToken } from './paysprint.util.js';
import { resolveTransaction } from './wallet.util.js';

/**
 * PaySprint payout: settles a retailer's PaySprint AEPS wallet to their bank.
 * Shared by the settlement controller and the reconciliation cron. Icchhamati's
 * Trade wallet settlement is a different rail (icchhamatiPayout.js).
 */

export const paysprintBaseUrl = () => process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/api/v1';

export const paysprintHeaders = () => ({
  Token: generatePaySprintToken(),
  Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
  'Content-Type': 'application/json',
});

const dmtBanksPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data/dmt_banks.json');
let dmtBanks = [];
try {
  dmtBanks = JSON.parse(fs.readFileSync(dmtBanksPath, 'utf-8'));
} catch (e) {
  console.error('Failed to load dmt_banks.json for PaySprint payout', e.message);
}

/** PaySprint's bank id for a bank name; 1177 is their fallback. */
export const getBankId = (bankName) => {
  const record = bankName && dmtBanks.find((b) => b.BankName && b.BankName.toLowerCase() === bankName.toLowerCase());
  return record ? String(record.BankId) : '1177';
};

/**
 * dotransaction answer -> SUCCESS / FAILED / PENDING. Only an explicit refusal
 * is FAILED (and refunded): a 5xx, an HTML page or an unknown shape may still
 * have moved the money, so those stay PROCESSING for the status check.
 */
export const classifyPayoutResponse = (resData, ackno) => {
  if (resData?.response_code === 1 || (resData?.status === true && ackno)) return 'SUCCESS';
  if (resData && typeof resData === 'object' && (resData.response_code === 0 || resData.status === false)) return 'FAILED';
  return 'PENDING';
};

/** Status enquiry txn_status -> our status. 0 failed, 1 success, 2/3/4 pending, in process, on hold. */
export const statusFromTxnStatus = (txnStatus) =>
  txnStatus === 1 ? 'SUCCESS' : txnStatus === 0 ? 'FAILED' : 'PROCESSING';

/**
 * Asks PaySprint where a held settlement stands and books the answer: SUCCESS
 * is recorded, FAILED refunds the PaySprint AEPS wallet (resolveTransaction
 * reads metadata.walletType = PS_AEPS), anything else stays held.
 * Returns { finalStatus, statusData }.
 */
export const reconcilePaysprintPayout = async (txn) => {
  const payload = { refid: txn.metadata?.refid || txn.transactionId };
  if (txn.metadata?.ackno) payload.ackno = txn.metadata.ackno;

  const { data: resData } = await axios.post(`${paysprintBaseUrl()}/service/payout/payout/status`, payload, {
    headers: paysprintHeaders(),
    validateStatus: () => true,
    timeout: 20000,
  });
  if (resData?.status === false) {
    // "Not found" and the like: the enquiry failed, not the payout. Keep it held.
    return { finalStatus: 'PROCESSING', statusData: null, message: resData?.message };
  }
  const statusData = resData?.data || {};
  const finalStatus = statusFromTxnStatus(statusData.txn_status);

  if (finalStatus === 'FAILED') {
    await resolveTransaction(txn.transactionId, 'FAILED', statusData.status || 'Settlement failed and refunded', 'PS_AEPS');
  } else if (finalStatus === 'SUCCESS') {
    await Transaction.updateOne(
      { _id: txn._id, status: { $in: ['PENDING', 'PROCESSING'] } },
      {
        $set: {
          status: 'SUCCESS',
          'metadata.ackno': statusData.ackno || txn.metadata?.ackno || null,
          'metadata.utr': statusData.utr || txn.metadata?.utr || null,
          'metadata.charges': statusData.charges,
          'metadata.apiMessage': statusData.status || 'Settlement successful',
        },
      }
    );
  }
  return { finalStatus, statusData };
};
