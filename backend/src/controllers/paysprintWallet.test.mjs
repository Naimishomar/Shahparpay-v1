// Run: node src/controllers/paysprintWallet.test.mjs
// A retailer on PaySprint has one more wallet, PaySprint AEPS, beside Utility
// and Trade. PaySprint money must never be booked to Utility / Trade (or the
// reverse), so the wallet map, the ledger split and payout verdicts are pinned here.
import assert from 'node:assert';
import MainWallet from '../models/mainWallet.model.js';
import AepsWallet from '../models/aepsWallet.model.js';
import { PaysprintAepsWallet } from '../models/paysprintWallet.model.js';
import { walletModelOf } from '../utils/wallet.util.js';
import { classifyPayoutResponse, statusFromTxnStatus } from '../utils/paysprintPayout.js';
import { payoutWindowOpen } from './paysprintWallet.controller.js';
import { getWalletLabel, getNarration, getWalletDeltas } from './walletLedger.controller.js';

// Wallet types resolve to their own collections; an unknown one is refused, never defaulted.
assert.equal(walletModelOf('MAIN'), MainWallet);
assert.equal(walletModelOf('AEPS'), AepsWallet);
assert.equal(walletModelOf('PS_AEPS'), PaysprintAepsWallet);
assert.notEqual(PaysprintAepsWallet.collection.name, AepsWallet.collection.name);
assert.throws(() => walletModelOf('PAYSPRINT'));
assert.throws(() => walletModelOf('PS_MAIN'), 'there is no PaySprint main wallet');

// Ledger labels follow the provider.
const ps = { metadata: { provider: 'paysprint' } };
assert.equal(getWalletLabel({ ...ps, type: 'AEPS_WITHDRAWAL' }), 'PaySprint AEPS');
assert.equal(getWalletLabel({ ...ps, type: 'AEPS_DEPOSIT' }), 'PaySprint AEPS');
// PaySprint's charges are paid from Utility and are not tagged provider, so they stay there.
assert.equal(getWalletLabel({ type: 'DAILY_AUTH_CHARGE', metadata: { chargedFor: 'paysprint' } }), 'Utility');

// Every PaySprint movement lands on the PaySprint AEPS wallet, never Utility / Trade.
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPS_WITHDRAWAL', amount: 1000 }), { main: 0, aeps: 1000 });
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPS_DEPOSIT', amount: 500 }), { main: 0, aeps: -500 });
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPS_SETTLEMENT', amount: 505.9 }), { main: 0, aeps: -505.9 });
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPS_DEPOSIT_REFUND', transactionId: 'REF-X', amount: 500 }), { main: 0, aeps: 500 });
assert.equal(getWalletDeltas({ type: 'DAILY_AUTH_CHARGE', amount: 1, metadata: { chargedFor: 'paysprint' } }).main, -1);
assert.equal(getWalletLabel({ type: 'AEPS_WITHDRAWAL', metadata: { provider: 'icchhamati' } }), 'Trade');
assert.match(getNarration({ ...ps, type: 'AEPS_SETTLEMENT', metadata: { provider: 'paysprint', bankAccount: '12' } }), /^PaySprint AEPS Wallet Settlement/);

// Payout verdicts: only an explicit refusal is FAILED (and refunded).
assert.equal(classifyPayoutResponse({ response_code: 1 }, null), 'SUCCESS');
assert.equal(classifyPayoutResponse({ status: true }, 'ACK1'), 'SUCCESS');
assert.equal(classifyPayoutResponse({ status: false, response_code: 0 }, null), 'FAILED');
assert.equal(classifyPayoutResponse('<html>502</html>', null), 'PENDING');
assert.equal(classifyPayoutResponse(null, null), 'PENDING');
assert.equal(statusFromTxnStatus(1), 'SUCCESS');
assert.equal(statusFromTxnStatus(0), 'FAILED');
assert.equal(statusFromTxnStatus(2), 'PROCESSING');
assert.equal(statusFromTxnStatus(undefined), 'PROCESSING');

// Settlement window, 09:00–21:00 IST by default (03:30–15:30 UTC).
assert.equal(payoutWindowOpen(new Date('2026-12-06T03:29:00Z')).open, false);
assert.equal(payoutWindowOpen(new Date('2026-12-06T03:30:00Z')).open, true);
assert.equal(payoutWindowOpen(new Date('2026-12-06T15:29:00Z')).open, true);
assert.equal(payoutWindowOpen(new Date('2026-12-06T15:30:00Z')).open, false);

// Logs never carry the biometric, the OTP or the full Aadhaar (UIDAI), nor PaySprint's keys.
{
  const { redactForLog } = await import('../utils/paysprint.util.js');
  const logged = JSON.stringify(redactForLog({ adhaarnumber: '123412341234', data: '<PidData/>', otp: '111222', mobilenumber: '9876543210', amount: 500 }));
  assert.ok(!logged.includes('12341234') && !logged.includes('PidData') && !logged.includes('111222') && !logged.includes('98765'));
  assert.ok(logged.includes('1234') && logged.includes('500'));
}

console.log('paysprintWallet: PaySprint AEPS kept apart from Utility / Trade OK');
process.exit(0);
