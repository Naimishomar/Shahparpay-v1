import Transaction from '../models/transaction.model.js';
import mongoose from 'mongoose';
import { retailerNetCommission } from '../utils/wallet.util.js';
import { checkTransactionStatus as refreshTransactionStatus } from '../utils/transactionStatus.js';

/**
 * Retailers are in India, and "today's earnings" has to mean their today. The
 * server may well run in UTC, where a 9pm IST sale falls on tomorrow and the
 * day a retailer is reading reads short.
 */
const IST = 'Asia/Kolkata';

/** A refund reverses a sale whose commission was already counted. */
const REFUND_PREFIX = /^REF(UND)?-/;

export const getRetailerStats = async (req, res) => {
  try {
    const userId = req.user.id;
    const { startDate, endDate } = req.query;

    // Range bounds are IST midnights whatever timezone the server runs in, or
    // "Today" and the chart's buckets drift 5½ hours on a UTC host.
    const istDay = () => new Date().toLocaleDateString('en-CA', { timeZone: IST });
    const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
    const from = isYmd(startDate) && isYmd(endDate) ? startDate : istDay();
    const to = isYmd(startDate) && isYmd(endDate) ? endDate : istDay();
    const dateFilter = {
      createdAt: {
        $gte: new Date(`${from}T00:00:00.000+05:30`),
        $lte: new Date(`${to}T23:59:59.999+05:30`),
      },
    };

    const transactions = await Transaction.find({
      userId,
      ...dateFilter,
    })
      .sort({ createdAt: -1 })
      .lean();

    let stats = {
      DMT: 0,
      RECHARGE: 0,
      AEPS_WITHDRAWAL: 0,
      AEPS_SETTLEMENT: 0,
      DIRECT_PAYOUT: 0,
      BILL_PAYMENT: 0,
      WALLET_TOPUP: 0, // UPI is sometimes wallet topup
      UPI_CASH_WITHDRAWAL: 0,
      TotalCommission: 0,
      TotalGrossCommission: 0,
      TotalCustomers: 0,
      TotalTransactionsAmount: 0,
    };

    let totalTransactionsAmount = 0;
    let uniqueCustomers = new Set();
    let recentSales = [];

    const startTime = dateFilter.createdAt.$gte.getTime();
    const endTime = dateFilter.createdAt.$lte.getTime();
    const binSize = Math.max((endTime - startTime) / 12, 1);
    const graphData = new Array(12).fill(0);

    transactions.forEach((txn) => {
      const isRefund = txn.transactionId && REFUND_PREFIX.test(String(txn.transactionId));
      if (txn.status === 'SUCCESS' && !isRefund) {
        if (stats[txn.type] !== undefined) {
          stats[txn.type] += txn.amount;
        }

        // Net of TDS: retailerEarned is the gross figure, and the wallet is
        // credited net, so reporting the gross overstates what was earned.
        stats.TotalCommission += retailerNetCommission(txn);
        stats.TotalGrossCommission += Number(txn.commissions?.retailerEarned) || 0;
        totalTransactionsAmount += txn.amount;

        // Group graph data
        const txnTime = new Date(txn.createdAt).getTime();
        let binIndex = Math.floor((txnTime - startTime) / binSize);
        if (binIndex >= 12) binIndex = 11;
        if (binIndex >= 0) graphData[binIndex] += txn.amount;

        // Track unique customers based on available metadata
        let identifier =
          txn.metadata?.aadhaar ||
          txn.metadata?.beneficiaryAccount ||
          txn.metadata?.caNumber ||
          txn.metadata?.mobile;
        if (identifier) {
          uniqueCustomers.add(identifier);
        }
      }

      if (recentSales.length < 5) {
        let service = 'Unknown';
        let details = 'N/A';
        let name =
          txn.metadata?.name ||
          txn.metadata?.customerName ||
          txn.metadata?.beneficiaryName ||
          'Customer';

        if (txn.type === 'RECHARGE' || txn.type === 'BILL_PAYMENT') {
          service = `Recharge / BBPS`;
          details = `Operator: ${txn.metadata?.operator || 'Unknown'}, No: ${txn.metadata?.caNumber || 'N/A'}`;
        } else if (txn.type === 'DMT') {
          service = 'DMT';
          details = `A/C: ${txn.metadata?.beneficiaryAccount || 'N/A'}`;
        } else if (txn.type === 'AEPS_WITHDRAWAL') {
          service = 'AEPS';
          details = `Aadhaar: *${txn.metadata?.aadhaar ? txn.metadata.aadhaar.slice(-4) : 'N/A'}`;
        } else if (txn.type === 'AEPS_SETTLEMENT') {
          service = 'Trade Wallet Settlement';
          details = `A/C: ${txn.metadata?.bankAccount || txn.metadata?.accountNumber || 'N/A'}`;
        } else if (txn.type === 'DIRECT_PAYOUT') {
          service = 'Direct Payout';
          details = `A/C: ${txn.metadata?.bankAccount || txn.metadata?.accountNumber || 'N/A'}`;
        } else if (txn.type === 'WALLET_TOPUP') {
          service = 'Wallet Topup';
          details = `Ref: ${txn.metadata?.utr || 'N/A'}`;
        }

        recentSales.push({
          service,
          details,
          name,
          amount: `₹${txn.amount.toFixed(2)}`,
          status: txn.status,
          date: txn.createdAt,
        });
      }
    });

    stats.TotalCommission = Math.round(stats.TotalCommission * 100) / 100;
    stats.TotalGrossCommission = Math.round(stats.TotalGrossCommission * 100) / 100;
    stats.TotalCustomers = uniqueCustomers.size;
    stats.TotalTransactionsAmount = totalTransactionsAmount;
    stats.graphData = graphData;
    // The bounds the buckets were cut from, so the chart labels them exactly.
    stats.graphRange = { start: dateFilter.createdAt.$gte, end: dateFilter.createdAt.$lte };

    return res.status(200).json({
      success: true,
      data: {
        stats,
        recentSales,
      },
    });
  } catch (error) {
    console.error('Dashboard error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/**
 * Commission earned per day, for the home screen's day strip.
 *
 * Deliberately not derived from the recent-transactions list: that call is
 * capped at a row limit and sorted newest first, so a busy retailer's earlier
 * days silently read zero once the cap is hit. This aggregates every matching
 * row in the window instead, so the figure cannot be truncated.
 *
 * Days are IST days and the amounts are net of TDS, which is what actually
 * reached the wallet.
 */
export const getCommissionByDay = async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 90);

    // One extra day of slack: the window is cut on the server's clock but
    // grouped by IST day, and the caller picks the keys it wants.
    const start = new Date();
    start.setDate(start.getDate() - days);
    start.setHours(0, 0, 0, 0);

    const match = {
      status: 'SUCCESS',
      createdAt: { $gte: start },
      transactionId: { $not: REFUND_PREFIX },
    };
    if (req.user.role !== 'admin') {
      match.userId = new mongoose.Types.ObjectId(String(req.user.id));
    }

    const rows = await Transaction.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: IST } },
          gross: { $sum: { $ifNull: ['$commissions.retailerEarned', 0] } },
          // The same netting rule as retailerNetCommission: prefer the TDS that
          // was actually stored, fall back to 2% for rows predating the field,
          // and never deduct any from cash-deposit commission.
          tds: {
            $sum: {
              $let: {
                vars: { gross: { $ifNull: ['$commissions.retailerEarned', 0] } },
                in: {
                  $cond: [
                    { $eq: ['$type', 'AEPS_DEPOSIT'] },
                    0,
                    {
                      $ifNull: [
                        '$commissions.retailerTds',
                        { $multiply: ['$$gross', 0.02] },
                      ],
                    },
                  ],
                },
              },
            },
          },
          count: { $sum: 1 },
        },
      },
    ]);

    const byDay = {};
    for (const row of rows) {
      byDay[row._id] = {
        commission: Math.round((row.gross - row.tds) * 100) / 100,
        count: row.count,
      };
    }

    return res.status(200).json({ success: true, data: byDay });
  } catch (error) {
    console.error('Commission by day error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

export const getRecentTransactions = async (req, res) => {
  try {
    const userId = req.user.id;
    const role = req.user.role;
    const { type, limit, startDate, endDate, page, status, search } = req.query;

    let query = {};
    if (role !== 'admin') {
      query.userId = userId;
    }

    if (type) {
      // A report can ask for more than one type: recharges and bill payments are
      // one screen. Prefixes are kept (AEPS still matches AEPS_WITHDRAWAL), and
      // each one is escaped — `type` is a query parameter, not something we
      // control, and it is being compiled into a regular expression.
      const prefixes = String(type)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      if (prefixes.length) {
        query.type = { $regex: new RegExp(`^(${prefixes.join('|')})`) };
      }
    }

    if (startDate && endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      query.createdAt = {
        $gte: new Date(startDate),
        $lte: end,
      };
    }

    // Paged mode (the app's reports): filtering happens here rather than over a
    // thousand rows on the phone, and one page goes back at a time. Without
    // `page` the endpoint answers exactly as before, for the web portal.
    const paged = page !== undefined;
    if (paged) {
      const wanted = String(status || '').toUpperCase();
      if (wanted === 'REFUNDED') {
        query.status = { $in: ['FAILED', 'REFUNDED'] };
        query['metadata.refundStatus'] = 'COMPLETED';
      } else if (wanted === 'PENDING') {
        // Pending is one word to a retailer; the gateways write either status.
        query.status = { $in: ['PENDING', 'PROCESSING'] };
      } else if (['SUCCESS', 'FAILED', 'PROCESSING'].includes(wanted)) {
        query.status = wanted;
      }
      const term = String(search || '').trim().slice(0, 64);
      if (term) {
        const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        query.$or = [
          'transactionId',
          'metadata.providerTxnId',
          'metadata.paysprintRef',
          'metadata.fpTransactionId',
          'metadata.operatorTxnId',
          'metadata.orderId',
          'metadata.apiResponse.data.transaction_id',
          'metadata.apiResponse.data.txnid',
          'metadata.utr',
          'metadata.rrn',
          'metadata.mobile',
          'metadata.name',
          'metadata.beneficiaryName',
          'metadata.benename',
          'metadata.caNumber',
          'metadata.operatorName',
        ].map((field) => ({ [field]: re }));
      }
    }

    const pageSize = paged ? Math.min(Math.max(Number(limit) || 30, 1), 100) : null;
    const pageNo = paged ? Math.max(Number(page) || 1, 1) : 1;

    const transactions = await Transaction.find(query)
      .sort({ createdAt: -1 })
      .skip(paged ? (pageNo - 1) * pageSize : 0)
      // One extra row says whether another page exists without a count query.
      .limit(paged ? pageSize + 1 : Math.min(Math.max(Number(limit) || 10, 1), 1000))
      .populate('userId', 'name businessName retailerId')
      .lean();
    const hasMore = paged && transactions.length > pageSize;
    if (hasMore) transactions.pop();

    // A failed transaction can be fully refunded after the provider rejects it.
    // Reports must show the final wallet outcome, otherwise retailers see a
    // debit-looking FAILED row even though the held amount was returned.
    const reportTransactions = transactions.map((transaction) => {
      const isRefunded =
        transaction.metadata?.refundStatus === 'COMPLETED' &&
        ['FAILED', 'REFUNDED'].includes(transaction.status);
      return isRefunded
        ? { ...transaction, status: 'REFUNDED', reportStatus: 'REFUNDED' }
        : transaction;
    });

    if (!paged) return res.status(200).json({ success: true, data: reportTransactions });

    // Totals for the whole filtered set, not just this page; only the first
    // page needs them.
    let summary;
    if (pageNo === 1) {
      // aggregate() does not cast like find() does: the user id must be an ObjectId.
      const match = query.userId ? { ...query, userId: new mongoose.Types.ObjectId(String(query.userId)) } : query;
      const [agg] = await Transaction.aggregate([
        { $match: match },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            volume: { $sum: { $toDouble: { $ifNull: ['$amount', 0] } } },
            success: {
              $sum: { $cond: [{ $eq: ['$status', 'SUCCESS'] }, { $toDouble: { $ifNull: ['$amount', 0] } }, 0] },
            },
            failed: { $sum: { $cond: [{ $eq: ['$status', 'FAILED'] }, 1, 0] } },
            commission: {
              $sum: {
                $cond: [
                  { $eq: ['$status', 'SUCCESS'] },
                  { $toDouble: { $ifNull: ['$commissions.retailerEarned', 0] } },
                  0,
                ],
              },
            },
          },
        },
      ]);
      summary = {
        count: agg?.count ?? 0,
        volume: agg?.volume ?? 0,
        success: agg?.success ?? 0,
        failed: agg?.failed ?? 0,
        commission: agg?.commission ?? 0,
      };
    }
    return res.status(200).json({ success: true, data: reportTransactions, page: pageNo, hasMore, summary });
  } catch (error) {
    console.error('Fetch transactions error:', error);
    return res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

/** Check one of the caller's pending transactions through its provider. */
export const checkRecentTransactionStatus = async (req, res) => {
  try {
    const query = { transactionId: String(req.params.transactionId || '').slice(0, 80) };
    if (req.user.role !== 'admin') query.userId = req.user.id;
    const txn = await Transaction.findOne(query);
    if (!txn) return res.status(404).json({ success: false, message: 'Transaction not found.' });

    const result = await refreshTransactionStatus(txn);
    return res.status(200).json({
      success: true,
      data: {
        transactionId: txn.transactionId,
        status: result.status,
        checked: result.checked,
        supported: result.supported,
        message: result.message || (result.checked
          ? `Latest provider status: ${result.status}.`
          : 'This transaction is not pending or processing.'),
      },
    });
  } catch (error) {
    console.error('Transaction status check failed:', error.message);
    return res.status(502).json({ success: false, message: 'Could not check this transaction status right now.' });
  }
};
