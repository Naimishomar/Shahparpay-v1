import mongoose from 'mongoose';

/**
 * A retailer's PaySprint AEPS wallet, in its own collection so no Icchhamati
 * service (Utility / Trade, MainWallet / AepsWallet) can ever spend PaySprint
 * money, nor the reverse. PaySprint is used for AEPS only:
 *
 * - in:  PaySprint AEPS withdrawals, Aadhaar Pay and their commission;
 * - out: PaySprint cash deposits (as Icchhamati deposits leave its Trade
 *        wallet) and settlement to the bank over PaySprint payout.
 *
 * PaySprint's charges (onboarding, daily 2FA) are paid from Utility like every
 * other service charge. The wallet PIN stays on AepsWallet: it is the
 * retailer's, not a provider's.
 */
const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, refPath: 'userModel', required: true },
    userModel: { type: String, required: true, enum: ['Retailer'], default: 'Retailer' },
    balance: { type: Number, default: 0 },
  },
  { timestamps: true }
);
schema.index({ userId: 1 }, { unique: true });

export const PaysprintAepsWallet = mongoose.model('PaysprintAepsWallet', schema);
