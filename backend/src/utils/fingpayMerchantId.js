import Retailer from '../models/users/retailer.model.js';

const COUNTER_ID = 'fingpay_merchant_login_id';
const SP_ID_PATTERN = /^SP\d{6}$/i;

const formatSpId = (seq) => `SP${String(1000 + seq).padStart(6, '0')}`;

const idInUse = (id) => Retailer.exists({
  $or: [
    { retailerId: id },
    { 'fingpayAeps.merchantLoginId': id },
  ],
});

/**
 * Allocates one SP ID from the same sequence used for Fingpay merchant IDs.
 * New retailer IDs can therefore be sent to Fingpay unchanged at registration.
 */
export const allocateFingpayMerchantId = async () => {
  for (let attempt = 0; attempt < 10000; attempt += 1) {
    const result = await Retailer.db.collection('counters').findOneAndUpdate(
      { _id: COUNTER_ID },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
    const seq = Number(result?.seq ?? result?.value?.seq ?? 1);
    if (!Number.isSafeInteger(seq) || seq < 0) throw new Error('Invalid Fingpay merchant ID sequence');
    const id = formatSpId(seq);
    if (!(await idInUse(id))) return id;
  }
  throw new Error('Could not allocate a unique Fingpay merchant ID');
};

/** Returns a non-reserving preview for legacy retailers not yet registered. */
export const previewFingpayMerchantId = async () => {
  const doc = await Retailer.db.collection('counters').findOne({ _id: COUNTER_ID });
  let seq = Number(doc?.seq ?? 0) + 1;
  for (let attempt = 0; attempt < 10000; attempt += 1, seq += 1) {
    const id = formatSpId(seq);
    if (!(await idInUse(id))) return id;
  }
  throw new Error('Could not preview a unique Fingpay merchant ID');
};

export const isFingpayMerchantId = (value) => SP_ID_PATTERN.test(String(value ?? '').trim());
