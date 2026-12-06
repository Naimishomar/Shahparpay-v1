import mongoose from 'mongoose';

/**
 * A retailer's two PaySprint wallets, in their own collections so no
 * Icchhamati service (Utility / Trade, MainWallet / AepsWallet) can ever spend
 * PaySprint money, nor the reverse. They mirror Icchhamati's pair:
 *
 * - PaysprintAepsWallet (like Trade): PaySprint AEPS withdrawals, Aadhaar Pay
 *   and their commission land here; PaySprint cash deposits are paid from it;
 *   settled to the bank over PaySprint payout, or moved to the Main wallet.
 * - PaysprintMainWallet (like Utility): pays PaySprint's charges (onboarding,
 *   daily 2FA). Filled only by a transfer from the PaySprint AEPS wallet.
 *
 * The wallet PIN stays on AepsWallet: it is the retailer's, not a provider's.
 */
const schema = () => {
  const s = new mongoose.Schema(
    {
      userId: { type: mongoose.Schema.Types.ObjectId, refPath: 'userModel', required: true },
      userModel: { type: String, required: true, enum: ['Retailer'], default: 'Retailer' },
      balance: { type: Number, default: 0 },
    },
    { timestamps: true }
  );
  s.index({ userId: 1 }, { unique: true });
  return s;
};

export const PaysprintAepsWallet = mongoose.model('PaysprintAepsWallet', schema());
export const PaysprintMainWallet = mongoose.model('PaysprintMainWallet', schema());
