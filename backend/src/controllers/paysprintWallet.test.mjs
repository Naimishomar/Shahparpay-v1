// Run: node src/controllers/paysprintWallet.test.mjs
// A retailer on PaySprint has four wallets: Icchhamati's Trade / Utility and
// PaySprint's AEPS / Main. A provider's service only ever moves its own
// wallets, so the wallet map, the ledger split and payout verdicts are pinned here.
import assert from 'node:assert';
import MainWallet from '../models/mainWallet.model.js';
import AepsWallet from '../models/aepsWallet.model.js';
import { PaysprintAepsWallet, PaysprintMainWallet } from '../models/paysprintWallet.model.js';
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
assert.equal(walletModelOf('PS_MAIN'), PaysprintMainWallet);
assert.notEqual(PaysprintMainWallet.collection.name, MainWallet.collection.name);
assert.notEqual(PaysprintMainWallet.collection.name, PaysprintAepsWallet.collection.name);

// Ledger labels follow the provider.
const ps = { metadata: { provider: 'paysprint' } };
assert.equal(getWalletLabel({ ...ps, type: 'AEPS_WITHDRAWAL' }), 'PaySprint AEPS');
assert.equal(getWalletLabel({ ...ps, type: 'AEPS_DEPOSIT' }), 'PaySprint AEPS');
assert.equal(getWalletLabel({ type: 'DAILY_AUTH_CHARGE', metadata: { provider: 'paysprint', walletType: 'PS_MAIN' } }), 'PaySprint Main');
assert.equal(getWalletLabel({ ...ps, type: 'AEPSTOMAIN' }), 'PaySprint AEPS→Main');

// Every PaySprint movement lands on the PaySprint AEPS wallet, never Utility / Trade.
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPS_WITHDRAWAL', amount: 1000 }), { main: 0, aeps: 1000 });
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPS_DEPOSIT', amount: 500 }), { main: 0, aeps: -500 });
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPS_SETTLEMENT', amount: 505.9 }), { main: 0, aeps: -505.9 });
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPS_DEPOSIT_REFUND', transactionId: 'REF-X', amount: 500 }), { main: 0, aeps: 500 });
// PaySprint's charges come out of PaySprint Main, never Utility; the transfer moves AEPS to Main.
assert.deepEqual(getWalletDeltas({ type: 'DAILY_AUTH_CHARGE', amount: 1, metadata: { provider: 'paysprint', walletType: 'PS_MAIN' } }), { main: -1, aeps: 0 });
assert.deepEqual(getWalletDeltas({ type: 'MERCHANT_ONBOARDING_CHARGE', amount: 150, metadata: { provider: 'paysprint', walletType: 'PS_MAIN' } }), { main: -150, aeps: 0 });
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPSTOMAIN', status: 'SUCCESS', amount: 200 }), { main: 200, aeps: -200 });
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPSTOMAIN', status: 'PROCESSING', amount: 200 }), { main: 0, aeps: -200 }, 'a held transfer has not reached Main');
assert.deepEqual(getWalletDeltas({ ...ps, type: 'AEPSTOMAIN', status: 'REFUNDED', transactionId: 'REF-PSW1', amount: 200 }), { main: 0, aeps: 200 });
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

console.log('paysprintWallet: PaySprint AEPS / Main kept apart from Trade / Utility OK');
process.exit(0);
