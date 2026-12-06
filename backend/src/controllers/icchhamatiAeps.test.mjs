// Run: node src/controllers/icchhamatiAeps.test.mjs
// The two calls that decide what a retailer sees and whether money moves.
import assert from 'node:assert';
import { onboardingStep, transactionOutcome, normaliseStates, normaliseBanks, recordStep, fingpayFailed, failureReason, correctedDraft, draftDetails, txnFields, readTxnRequest, aadhaarAddress, normaliseUpiCashWithdrawalResponse } from './icchhamatiAeps.controller.js';
import { parseServicesUpdate, aepsKycDone } from '../utils/services.js';

// --- Receipt fields from /doAeps ------------------------------------------

{
  // Live shape: Fingpay's result one level under the docs' data.
  const live = txnFields({ status: 1, data: { status: true, message: 'Request Completed', statusCode: 10000, data: { transactionAmount: 1100, balanceAmount: '5420.50', bankRRN: '4291', fpTransactionId: 'FP1' } } });
  assert.equal(live.transactionAmount, 1100);
  assert.equal(live.balanceAmount, '5420.50');
  assert.equal(live.bankRRN, '4291');
  assert.equal(live.data, undefined);
  // Docs shape still reads.
  assert.equal(txnFields({ status: 1, data: { status: true, balanceAmount: '10', fpTransactionId: 'FP2' } }).fpTransactionId, 'FP2');
  assert.deepEqual(txnFields(null), {});
  // The documented cash-deposit answer: data.status is a word, the fields have other names.
  const cd = { status: 1, message: 'Transaction Successful', data: { merchant_tran_id: 'CDTXN1', amount: 2000, rrn: '4318', status: 'Success', balance: '14500.00' } };
  assert.equal(transactionOutcome(cd), 'SUCCESS');
  assert.equal(txnFields(cd).bankRRN, '4318');
  assert.equal(txnFields(cd).balanceAmount, '14500.00');
  assert.equal(txnFields(cd).fpTransactionId, 'CDTXN1');
  assert.equal(transactionOutcome({ status: 1, data: { status: 'Failed' } }), 'FAILED');
  assert.equal(transactionOutcome({ status: 1, data: { status: 'Pending' } }), 'PROCESSING');

  // UPI-CW initiation: current Icchhamati shape returns a base64 PNG and uses
  // refId/fpTxnId instead of qrCode/partnerRequestId/fingpayTxnId.
  {
    const current = normaliseUpiCashWithdrawalResponse({
      status: true,
      data: {
        intentLink: 'iVBORw0KGgoAAAANSUhEUg==',
        fpTxnId: 'QCWA123',
        refId: 'UPICW123',
        amount: 500,
        expiryDate: '30',
        qrExpiryIn: 30,
      },
    });
    assert.equal(current.partnerRequestId, 'UPICW123');
    assert.equal(current.fingpayTxnId, 'QCWA123');
    assert.equal(current.qrCode, null);
    assert.match(current.qrImage, /^data:image\/png;base64,/);
    assert.equal(current.expiresIn, 30);
  }
}

// --- Correcting a draft ----------------------------------------------------

{
  const draft = {
    latitude: '22.6552', longitude: '88.3429', shop_name: 'A2Z', shop_address: '4/1 Victoria Lane Telinipara',
    shop_city: 'Hooghly', shop_district: 'Hooghly', state_id: 28, shop_pin_code: '712125', full_name: 'W H',
    phone: '9000002742', email: 'a@b.co', pan_no: 'ABCDE1234F', aadhaar_number: '123412349518',
    account_number: '123456789', ifsc_code: 'BKID0004268', bank_name: 'Bank of India', bank_branch: 'X',
    aeps_status: 1,
  };
  // Only the named field changes; the rest goes back as the draft holds it, identity included.
  const { body } = correctedDraft(draft, { phone: ' 8240039776 ', ifsc_code: 'bkid0004268' });
  assert.equal(body.phone, '8240039776');
  assert.equal(body.ifsc_code, 'BKID0004268');
  assert.equal(body.pan_no, 'ABCDE1234F');
  assert.equal(body.state_id, '28');
  assert.equal(body.aeps_status, undefined);
  // Identity is not editable even when sent.
  assert.equal(correctedDraft(draft, { pan_no: 'ZZZZZ9999Z', phone: '8240039776' }).body.pan_no, 'ABCDE1234F');
  assert.match(correctedDraft(draft, { phone: '12345' }).error, /mobile/);
  assert.match(correctedDraft(draft, { shop_address: 'Kolkata' }).error, /full shop address/);
  assert.equal(correctedDraft(draft, {}).error, 'Nothing to update.');
  // Aadhaar address equal to the draft's: nothing to resend, so a re-verify never loops.
  assert.equal(correctedDraft(draft, { shop_address: '4/1 Victoria Lane Telinipara', shop_pin_code: '712125' }).error, 'Nothing to update.');
  assert.deepEqual(Object.keys(correctedDraft(draft, { shop_address: '4/1 Victoria Lane Telinipara', shop_pin_code: '712126' }).body).length > 0, true);
  assert.equal(correctedDraft(draft, { shop_address: '4/1 Victoria Lane Telinipara', shop_pin_code: '712126' }).body.shop_pin_code, '712126');
  assert.deepEqual(Object.keys(draftDetails(draft)).sort(), ['account_number', 'bank_branch', 'bank_name', 'email', 'ifsc_code', 'phone', 'shop_address', 'shop_city', 'shop_district', 'shop_pin_code', 'state_id']);
}

// --- Fingpay's answer inside Icchhamati's ---------------------------------

assert.equal(fingpayFailed({ status: 1, message: 'Success', data: { status: false, message: 'Invalid device' } }), true);
assert.equal(fingpayFailed({ status: 1, data: { status: true, primaryKeyId: '1' } }), false);
assert.equal(fingpayFailed({ status: 1, data: { aeps_status: 0 } }), false);

// --- onboarding step ------------------------------------------------------

const verified = {
  pan_verified_at: 1,
  phone_verified_at: 1,
  email_verified_at: 1,
  aadhaar_verified_at: 1,
  bank_verified_at: 1,
};
// The retailer sees Fingpay's actual reason, not its generic "error occured in validation".
const blocked = {
  status: 0,
  message: 'Blocked pan. Your not authorized to onboard.Given shop address is not valid.\n',
  data: {
    status: false,
    message: 'error occured in validation',
    data: { merchantStatus: false, remarks: 'Blocked pan. Your not authorized to onboard.Given shop address is not valid.\n', errorCodes: '5026,5036,' },
    statusCode: 10022,
  },
};
const reason = failureReason(blocked, 'AEPS onboarding failed.');
assert.match(reason, /^Blocked pan\. Your not authorized to onboard\. Given shop address is not valid\./);
assert.match(reason, /PAN is blocked/);
assert.match(reason, /Edit shop address/);
assert.doesNotMatch(reason, /error occured in validation/);
assert.equal(failureReason({ status: 1, data: { status: false, message: 'Invalid OTP' } }, 'x'), 'Invalid OTP');
assert.equal(failureReason({ status: 0, message: 'Outlet ID is required' }, 'x'), 'Outlet ID is required');

assert.equal(onboardingStep(null), 'register');
assert.equal(
  onboardingStep({ ...verified, pan_verified_at: 0, phone_verified_at: 0 }),
  'pan',
  'PAN is checked first'
);
assert.equal(onboardingStep({ ...verified, email_verified_at: 0 }), 'email');
assert.equal(onboardingStep({ ...verified, bank_verified_at: 0 }), 'bank');
assert.equal(onboardingStep({ ...verified, aeps_status: 3 }), 'video', 'no video yet');
const filmed = { ...verified, video_url: 'https://x/v.mp4', shop_inner: 'https://x/i.jpg', shop_outer: 'https://x/o.jpg' };
assert.equal(onboardingStep({ ...filmed, video_kyc_status: 2, aeps_status: 0 }), 'video', 'rejected video goes back');
assert.equal(onboardingStep({ ...filmed, shop_inner: null, video_kyc_status: 1, aeps_status: 0 }), 'video', 'rejected photo goes back');
assert.equal(onboardingStep({ ...filmed, shop_outer: '', video_kyc_status: 1, aeps_status: 4 }), 'ready', 'live merchants keep working');
assert.equal(onboardingStep({ ...filmed, bank_verified_at: 0, video_kyc_status: 1, aeps_status: 0 }), 'bank', 'a cleared check goes back');
assert.equal(onboardingStep({ ...filmed, video_kyc_status: 0, aeps_status: 0 }), 'video_review');
assert.equal(onboardingStep({ ...filmed, video_kyc_status: 1, aeps_status: 0 }), 'onboard');
assert.equal(onboardingStep({ ...filmed, video_kyc_status: 1, aeps_status: 1 }), 'ekyc');
assert.equal(onboardingStep({ ...filmed, video_kyc_status: 1, aeps_status: '2' }), 'ekyc', 'OTP verified, fingerprint pending');
assert.equal(onboardingStep({ ...filmed, video_kyc_status: 1, aeps_status: 3 }), 'twofa');
assert.equal(onboardingStep({ ...filmed, video_kyc_status: 1, aeps_status: 4 }), 'ready');

// --- transaction outcome --------------------------------------------------

assert.equal(
  transactionOutcome({ status: 1, data: { status: true, statusCode: 10000 } }),
  'SUCCESS'
);
assert.equal(
  transactionOutcome({ status: 1, data: { status: false, message: 'Insufficient funds' } }),
  'FAILED'
);
assert.equal(transactionOutcome({ status: 0, message: 'Invalid biometric' }), 'FAILED');

// Anything short of an answer must never read as FAILED: the bank may have
// debited the customer, and FAILED would skip crediting the retailer.
assert.equal(transactionOutcome(null), 'PROCESSING', 'timeout');
assert.equal(transactionOutcome({ status: 2 }), 'PROCESSING');
const crash = {
  status: 0,
  message: 'An unexpected error occurred: Attempt to read property "mid" on null',
};
assert.equal(transactionOutcome(crash), 'PROCESSING');
const http500 = { status: 0, message: 'Server Error' };
Object.defineProperty(http500, 'httpStatus', { value: 502 });
assert.equal(transactionOutcome(http500), 'PROCESSING');

// Cash deposit (CD) carries an amount like a withdrawal, within the same cap.
const cd = { aepsType: 'cd', aadhaarNumber: '123412341234', customerMobile: '9876543210', bankID: '607152' };
assert.equal(readTxnRequest({ ...cd, amount: 500 }).amount, 500);
assert.equal(readTxnRequest({ ...cd, amount: 500 }).aepsType, 'CD');
assert.ok(readTxnRequest(cd).error, 'a deposit needs an amount');
assert.ok(readTxnRequest({ ...cd, amount: 10001 }).error, 'a deposit is capped like a withdrawal');
assert.equal(readTxnRequest({ ...cd, aepsType: 'BE', amount: 500 }).amount, undefined);
// Cash withdrawal and Aadhaar Pay go in multiples of ₹100.
assert.equal(readTxnRequest({ ...cd, aepsType: 'CW', amount: 4100 }).amount, 4100);
assert.ok(readTxnRequest({ ...cd, aepsType: 'CW', amount: 4150 }).error, 'withdrawal must be a multiple of 100');
assert.ok(readTxnRequest({ ...cd, aepsType: 'M', amount: 4150 }).error, 'Aadhaar Pay must be a multiple of 100');
assert.equal(readTxnRequest({ ...cd, aepsType: 'CD', amount: 4150 }).amount, 4150, 'deposit takes any amount');

// --- services update ------------------------------------------------------

assert.deepEqual(parseServicesUpdate({ disabledServices: ['aeps'] }).set, {
  disabledServices: ['aeps'],
});
assert.ok(parseServicesUpdate({}).error);
// The admin's AEPS provider pick: one provider or both; anything else is refused.
assert.deepEqual(parseServicesUpdate({ aepsProvider: 'both' }).set, { aepsProvider: 'both' });
assert.ok(parseServicesUpdate({ aepsProvider: 'fingpay' }).error);

// KYC done follows the provider(s) the admin picked.
{
  const ready = { icchhamatiAeps: { step: 'ready' } };
  const piped = { activeAepsPipes: ['bank2'] };
  assert.equal(aepsKycDone({ ...ready }), true, 'no provider stored means Icchhamati');
  assert.equal(aepsKycDone({ aepsProvider: 'paysprint', ...ready }), false, 'Icchhamati step does not count for a PaySprint-only retailer');
  assert.equal(aepsKycDone({ aepsProvider: 'paysprint', ...piped }), true);
  assert.equal(aepsKycDone({ aepsProvider: 'icchhamati', ...piped }), false, 'PaySprint pipes do not count on Icchhamati');
  assert.equal(aepsKycDone({ aepsProvider: 'both', ...piped }), true);
  assert.equal(aepsKycDone({ aepsProvider: 'both', ...ready }), true);
  assert.equal(aepsKycDone({ aepsProvider: 'both' }), false);
}

// --- provider lists (shapes as the live gateway returns them) --------------

const states = normaliseStates([
  { stateId: 26, state: 'Uttarakhand', activeFlag: 1, stateCode: 'UK' },
  { stateId: 31, state: 'uttarakhand', activeFlag: 1, stateCode: 'UK' },
  { stateId: 30, state: 'Delhi', activeFlag: 1, stateCode: 'DL' },
  { stateId: 99, state: 'Select State', activeFlag: 1, stateCode: null },
]);
assert.deepEqual(states, [
  { stateId: '30', stateName: 'Delhi' },
  { stateId: '26', stateName: 'Uttarakhand' },
], 'placeholder dropped, duplicate state kept once');

assert.deepEqual(
  normaliseBanks([
    { id: 86, activeFlag: 1, bankName: 'Last Used Bank', iinno: 'NULL' },
    { id: 112, activeFlag: 1, bankName: 'Airtel Payment Bank', iinno: 990320 },
  ]),
  [{ iinno: '990320', bankName: 'Airtel Payment Bank' }],
  'a bank with no IIN cannot be transacted on'
);

// --- recorded step and "KYC verified" ---------------------------------------

const fakeRetailer = (step, done) => {
  const r = { icchhamatiAeps: { step }, isMerchantKycComplete: done, saves: 0 };
  r.save = async () => { r.saves += 1; };
  return r;
};
let r = fakeRetailer(null, true); // verified on PaySprint, never seen on Icchhamati
await recordStep(r, 'video_review');
assert.equal(r.isMerchantKycComplete, false, 'an old PaySprint verification does not count on Icchhamati');
assert.equal(r.icchhamatiAeps.step, 'video_review');
r = fakeRetailer('ekyc', false);
await recordStep(r, 'twofa');
assert.equal(r.isMerchantKycComplete, true, 'eKYC done: only the daily login is left');
r = fakeRetailer('ready', true);
await recordStep(r, 'ready');
assert.equal(r.saves, 0, 'nothing changed, nothing written');

// --- Shop address from Aadhaar -----------------------------------------------

{
  const split = aadhaarAddress({ status: 1, data: { house: '4/1', street: 'Victoria Lane', loc: 'Telinipara', vtc: 'Bhadreswar', dist: 'Hooghly', pc: 712125 } });
  assert.deepEqual(split, { shop_address: '4/1, Victoria Lane, Telinipara, Bhadreswar', shop_city: 'Bhadreswar', shop_district: 'Hooghly', shop_pin_code: '712125' });
  assert.equal(aadhaarAddress({ status: 1, data: { data: { address: '12 MG Road, Indore' } } }).shop_address, '12 MG Road, Indore');
  assert.equal(aadhaarAddress({ status: 1, data: { address: { house: '9', street: 'Ring Road', dist: 'Patna', pc: '800001' } } }).shop_district, 'Patna');
  assert.equal(aadhaarAddress({ status: 1, message: 'Aadhaar verified', data: null }), null);
  assert.equal(aadhaarAddress({ status: 1, data: { vtc: 'Kolkata' } }), null, 'too short to pass the draft check');
}

console.log('icchhamatiAeps tests passed');
