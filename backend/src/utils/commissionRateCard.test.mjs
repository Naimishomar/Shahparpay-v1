// Run: node src/utils/commissionRateCard.test.mjs
// Retailer rates from "Retailer Service Commission Structure" (Nov 2026), partner
// rates from "Proposal all service Final 6-10-2026". Where the provider's
// commission is known (AEPS, Micro ATM) the merchant, partner and admin columns
// must add up to it, so the admin's share never goes negative or leaks.
import assert from 'node:assert';
import {
  getAepsWithdrawalCommission,
  getAepsDepositCommission,
  getMatmCommission,
  getDistributorCommission,
  getApiCommission,
  PAY_DISTRIBUTORS,
  getBbpsCommission,
  getBbpsCharge,
  getDmtCharge,
} from './wallet.util.js';

const round2 = (n) => Math.round(n * 100) / 100;
const admin = (type, retailer, amount) =>
  round2(
    getApiCommission(type, amount) - retailer(amount) - (PAY_DISTRIBUTORS ? getDistributorCommission(type, amount) : 0)
  );

// AEPS withdrawal: 0.40% through ₹3,000, then flat ₹12 through ₹10,000.
assert.strictEqual(getAepsWithdrawalCommission(299), 0);
assert.strictEqual(getAepsWithdrawalCommission(300), 1.2);
assert.strictEqual(getAepsWithdrawalCommission(1000), 4);
assert.strictEqual(getAepsWithdrawalCommission(2000), 8);
assert.strictEqual(getAepsWithdrawalCommission(3000), 12);
assert.strictEqual(getAepsWithdrawalCommission(3001), 12);
assert.strictEqual(getAepsWithdrawalCommission(10000), 12);
assert.strictEqual(getAepsWithdrawalCommission(10001), 0);
assert.strictEqual(getDistributorCommission('AEPS_WITHDRAWAL', 2000), 2);
assert.strictEqual(getDistributorCommission('AEPS_WITHDRAWAL', 5000), 0.5);
assert.strictEqual(admin('AEPS_WITHDRAWAL', getAepsWithdrawalCommission, 5000), 1.5);
assert.strictEqual(admin('AEPS_WITHDRAWAL', getAepsWithdrawalCommission, 10000), 1.5);

// AEPS cash deposit: 0.30% through ₹3,000, then flat ₹11 through ₹10,000.
assert.strictEqual(getAepsDepositCommission(299), 0);
assert.strictEqual(getAepsDepositCommission(300), 0.9);
assert.strictEqual(getAepsDepositCommission(1000), 3);
assert.strictEqual(getAepsDepositCommission(3000), 9);
assert.strictEqual(getAepsDepositCommission(3001), 11);
assert.strictEqual(getAepsDepositCommission(10000), 11);
assert.strictEqual(getAepsDepositCommission(10001), 0);
assert.strictEqual(getDistributorCommission('AEPS_DEPOSIT', 1000), 0.25);
assert.strictEqual(admin('AEPS_DEPOSIT', getAepsDepositCommission, 1000), 1.2);
assert.strictEqual(admin('AEPS_DEPOSIT', getAepsDepositCommission, 5000), 1.75);

// Micro ATM follows the requested AEPS cash-withdrawal retailer schedule.
assert.strictEqual(getMatmCommission(299), 0);
assert.strictEqual(getMatmCommission(400), 1.6);
assert.strictEqual(getMatmCommission(1000), 4);
assert.strictEqual(getMatmCommission(3000), 12);
assert.strictEqual(getMatmCommission(3001), 12);
assert.strictEqual(getMatmCommission(10000), 12);
assert.strictEqual(admin('MATM', getMatmCommission, 5000), 1.5);
assert.strictEqual(admin('MATM', getMatmCommission, 400), 0.2);
assert.strictEqual(admin('MATM', getMatmCommission, 1000), 0.5);

// Recharge partner is a flat ₹0.20; BBPS partner ₹0.25 except FASTag and credit card.
assert.strictEqual(getDistributorCommission('RECHARGE', 500), 0.2);
assert.strictEqual(getDistributorCommission('BILL_PAYMENT', 900, 'Electricity'), 0.25);
assert.strictEqual(getDistributorCommission('BILL_PAYMENT', 900, 'FASTag'), 0);
assert.strictEqual(getDistributorCommission('BILL_PAYMENT', 900, 'Credit Card'), 0);
assert.strictEqual(getBbpsCommission(900, 'Electricity'), 1);
assert.strictEqual(getBbpsCommission(1000, 'FASTag'), 0.5);
assert.strictEqual(getBbpsCommission(1000, 'Credit Card'), 0);
assert.strictEqual(getBbpsCharge('Credit Card'), 10);
assert.strictEqual(getBbpsCharge('Electricity'), 0);

// DMT charge slabs, plus 18% GST.
assert.deepStrictEqual(getDmtCharge(1000), { fee: 6, gst: 1.08, total: 7.08 });
assert.strictEqual(getDmtCharge(2000).fee, 6);
assert.strictEqual(getDmtCharge(3000).fee, 7);
assert.strictEqual(getDmtCharge(4000).fee, 8);
assert.strictEqual(getDmtCharge(5000).total, 10.62);
assert.strictEqual(getDistributorCommission('DMT', 5000), 0.25);

// PAN ₹1 and ITR ₹25 to the partner.
assert.strictEqual(getDistributorCommission('PAN_SERVICE'), 1);
assert.strictEqual(getDistributorCommission('ITR', 600), 25);
assert.strictEqual(getDistributorCommission('GST_REGISTRATION', 600), 0);

console.log('commission rate card: all assertions passed');

// Icchhamati pays a flat ₹2 per bill. "Other" billers must pay the retailer less
// than that on any bill, however large, or every big bill is a loss.
{
  const { getBbpsCommission } = await import('./wallet.util.js');
  for (const amount of [100, 1000, 10000, 100000]) {
    assert.ok(getBbpsCommission(amount, 'other') < 2, `other biller on ₹${amount} pays the retailer ₹2 or more`);
  }
  assert.strictEqual(getBbpsCommission(1000, 'other'), 1);
}
console.log('other billers: below what Icchhamati pays on every bill');
