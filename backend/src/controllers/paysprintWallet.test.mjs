// Run: node src/controllers/paysprintWallet.test.mjs
// A retailer works on one provider. PaySprint retailers use the same two
// wallets (called AEPS / Main), get only PaySprint's services, and PaySprint's
// payout verdicts must only refund on an explicit refusal.
import assert from 'node:assert';
import { walletModelOf } from '../utils/wallet.util.js';
import { classifyPayoutResponse, statusFromTxnStatus } from '../utils/paysprintPayout.js';
import { payoutWindowOpen } from './paysprintWallet.controller.js';
import { getWalletLabel, getWalletDeltas, walletLabelFor } from './walletLedger.controller.js';
import { aepsProviderOf, usesAepsProvider, providerOffers, parseAepsProvider } from '../utils/services.js';

// One provider, never both; the retired 'both' reads as Icchhamati.
assert.equal(parseAepsProvider('both'), null);
assert.equal(aepsProviderOf({ aepsProvider: 'both' }), 'icchhamati');
assert.equal(aepsProviderOf({}), 'icchhamati');
assert.equal(usesAepsProvider({ aepsProvider: 'paysprint' }, 'icchhamati'), false);

// PaySprint retailers: AEPS, Micro ATM, PAN, TaxSuite and leads only.
const ps = { aepsProvider: 'paysprint' };
for (const key of ['aeps', 'matm', 'pan', 'itr', 'lead']) assert.ok(providerOffers(ps, key), key);
for (const key of ['dmt', 'payout', 'recharge', 'bbps', 'collect']) assert.ok(!providerOffers(ps, key), key);
for (const key of ['dmt', 'recharge', 'bbps', 'collect', 'aeps']) assert.ok(providerOffers({ aepsProvider: 'icchhamati' }, key), key);

// No separate PaySprint wallets any more.
assert.throws(() => walletModelOf('PS_AEPS'));
assert.throws(() => walletModelOf('PS_MAIN'));

// Same wallets, PaySprint names.
assert.equal(walletLabelFor('Trade', true), 'AEPS');
assert.equal(walletLabelFor('Trade→Utility', true), 'AEPS→Main');
assert.equal(walletLabelFor('Trade', false), 'Trade');

// PaySprint rows book like Icchhamati's: deposits and refunds on the AEPS wallet, charges on Main.
const row = (over) => ({ metadata: { provider: 'paysprint', walletType: 'AEPS' }, ...over });
assert.deepEqual(getWalletDeltas(row({ type: 'AEPS_WITHDRAWAL', amount: 1000 })), { main: 0, aeps: 1000 });
assert.deepEqual(getWalletDeltas(row({ type: 'AEPS_DEPOSIT', amount: 500 })), { main: 0, aeps: -500 });
assert.deepEqual(getWalletDeltas(row({ type: 'AEPS_DEPOSIT_REFUND', transactionId: 'REF-X', amount: 500 })), { main: 0, aeps: 500 });
assert.deepEqual(getWalletDeltas(row({ type: 'AEPS_SETTLEMENT', amount: 505.9 })), { main: 0, aeps: -505.9 });
assert.deepEqual(getWalletDeltas({ type: 'DAILY_AUTH_CHARGE', amount: 1, metadata: { provider: 'paysprint', walletType: 'MAIN' } }), { main: -1, aeps: 0 });
assert.deepEqual(getWalletDeltas(row({ type: 'AEPSTOMAIN', status: 'SUCCESS', amount: 200 })), { main: 200, aeps: -200 });
assert.deepEqual(getWalletDeltas(row({ type: 'AEPSTOMAIN', status: 'PROCESSING', amount: 200 })), { main: 0, aeps: -200 }, 'a held transfer has not reached Main');
assert.deepEqual(getWalletDeltas(row({ type: 'AEPSTOMAIN', status: 'REFUNDED', transactionId: 'REF-PSW1', amount: 200 })), { main: 0, aeps: 200 });
assert.equal(getWalletLabel(row({ type: 'AEPS_WITHDRAWAL' })), 'Trade');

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

console.log('paysprintWallet: one provider, its services, two wallets OK');
process.exit(0);
