import mongoose from 'mongoose';
import bcrypt from 'bcrypt';

const retailerSchema = new mongoose.Schema(
  {
    retailerId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    // Icchhamati MATM outlets are provider-provisioned and may differ from
    // the normal retailer/AEPS merchant code.
    matmOutletId: {
      type: String,
      trim: true,
      default: null,
    },
    // A self-signed-up retailer has none until an admin approves them, and may
    // stay directly under the admin (null) after that.
    distributorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Distributor',
      default: null,
      required: function () {
        return this.signupSource !== 'self';
      },
    },
    // 'self': signed up from the app, and kept out of the dashboard until an
    // admin approves. A distributor's retailers are approved when created.
    signupSource: { type: String, enum: ['distributor', 'self'], default: 'distributor' },
    verificationStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved' },
    verificationNote: { type: String, trim: true, default: null },
    verifiedAt: { type: Date, default: null },
    // Set once a self signup's ₹99 onboarding charge is captured (topup.controller SIGNUP_FEE).
    signupFeePaidAt: { type: Date, default: null },
    name: {
      type: String,
      required: true,
      trim: true,
      minLength: [3, 'Name must be at least 3 characters long'],
    },
    prefix: { type: String, default: 'Mr' },
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    dob: { type: String },

    // Services the distributor has switched off for this retailer (keys from
    // utils/services.js). Empty means everything is on.
    disabledServices: { type: [String], default: [] },

    // Legacy package labels; superseded by disabledServices.
    dmtPackage: { type: String },
    rechargePackage: { type: String },
    aepsPackage: { type: String },
    bbpsPackage: { type: String },
    payoutPackage: { type: String },
    cmsPackage: { type: String },
    ccpayPackage: { type: String },
    payinPackage: { type: String },
    upiPackage: { type: String },

    // Branding / Info
    website: { type: String },
    brandName: { type: String },
    companyRegisterName: { type: String },
    supportEmail: { type: String },
    supportMobile: { type: String },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email'],
    },
    contactNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    // Set when an admin deactivates the account; a distributor cannot reactivate it.
    deactivatedByAdmin: { type: Boolean, default: false },
    // Bumped on logout and password change; refresh tokens carry it, so old ones stop working.
    tokenVersion: { type: Number, default: 0 },
    password: {
      type: String,
      required: true,
      trim: true,
    },
    address: {
      city: { type: String, required: true },
      landmark: { type: String },
      district: { type: String, required: true },
      state: { type: String, required: true },
    },
    businessName: { type: String, required: true },
    businessAddress: { type: String, required: true },
    // Icchhamati payout (type 3) beneficiary ids for Trade Wallet settlement. The provider's
    // beneficiary list only returns DMT (type 2) ones, so these are kept here and fetched by id.
    payoutBeneficiaryIds: { type: [String], default: [] },
    aadhaarNumber: {
      type: String,
      required: true,
      unique: true,
      match: [/^[2-9]{1}[0-9]{11}$/, 'Please enter a valid Aadhar number'],
    },
    aadhaarPicture: { type: String, required: true }, // Cloudinary URL
    panNumber: {
      type: String,
      required: true,
      unique: true,
      match: [/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, 'Please enter a valid PAN number'],
    },
    panPicture: { type: String, required: true }, // Cloudinary URL
    hasGst: { type: Boolean, default: false },
    gstNumber: { type: String },
    isActive: {
      type: Boolean,
      default: true,
    },
    role: {
      type: String,
      default: 'retailer',
    },
    profilePicture: {
      type: String,
      default: null,
    },
    customers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Customer',
      },
    ],
    bank: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BankAccount',
    },
    lastDailyAuthDate: {
      type: Date,
      default: null,
    },
    dailyAuthDates: {
      type: Map,
      of: Date,
      default: {},
    },
    isMerchantKycComplete: {
      type: Boolean,
      default: false,
    },
    isExistingMerchant: {
      type: Boolean,
      default: false,
    },
    activeAepsPipes: [
      {
        type: String,
      },
    ],
    lastPipeCheckDate: {
      type: Date,
      default: null,
    },
    // The provider the retailer works on, chosen by the admin at approval and
    // changeable later: exactly one. PaySprint retailers get only PaySprint's
    // services (see PAYSPRINT_SERVICES). 'both' is retired; it reads as Icchhamati.
    aepsProvider: {
      type: String,
      enum: ['paysprint', 'icchhamati', 'fingpay', 'both'],
      default: 'icchhamati',
    },
    // Icchhamati (Fingpay) AEPS merchant. `outletId` is the MID their draft API
    // assigns and every later call is keyed by; the device is the scanner the
    // merchant registered for eKYC and 2FA.
    icchhamatiAeps: {
      outletId: { type: String, default: null },
      draftId: { type: Number, default: null },
      deviceIMEI: { type: String, default: null },
      deviceName: { type: String, default: null },
      aadhaarBankIIN: { type: String, default: null },
      // The onboarding step last seen (see onboardingStep), so a distributor
      // can see who is stuck where without asking the provider for everyone.
      step: { type: String, default: null },
      stepAt: { type: Date, default: null },
    },
    // Direct Fingpay merchant state; sensitive credentials stay server-only.
    fingpayAeps: {
      merchantLoginId: { type: String, default: null, select: false },
      merchantLoginPin: { type: String, default: null, select: false },
      deviceIMEI: { type: String, default: null },
      deviceName: { type: String, default: null },
      aadhaarBankIIN: { type: String, default: null },
      ekycTransactionId: { type: String, default: null, select: false },
      ekycPrimaryKeyId: { type: Number, default: null, select: false },
      ekycEncodedTxnId: { type: String, default: null, select: false },
      ekycOtpSentAt: { type: Date, default: null, select: false },
      ekycOtpVerifiedAt: { type: Date, default: null, select: false },
      ekycProviderStatus: { type: String, default: null },
      bankKycProviderStatus: { type: String, default: null },
      twoFactorAt: { type: Date, default: null },
      aadhaarPayTwoFactorAt: { type: Date, default: null },
      step: { type: String, default: null },
      stepAt: { type: Date, default: null },
    },
    // PaySprint's registered base location for AEPS geo-fencing, and the audit
    // trail behind it. PaySprint caps base-location changes at three per
    // merchant per calendar year and silently no-ops past that, so every
    // successful change is counted here — otherwise a retailer burns the quota
    // without anyone knowing and every later attempt appears to work while
    // changing nothing.
    aepsBaseLocation: {
      lat: { type: Number, default: null },
      long: { type: Number, default: null },
      updatedAt: { type: Date, default: null },
      // Reset when the calendar year in `countYear` no longer matches today's.
      countYear: { type: Number, default: null },
      countThisYear: { type: Number, default: 0 },
    },

    // The virtual account behind this retailer's collection QR. Standing, not
    // per-payment, so it is kept rather than regenerated on every visit.
    collectionQr: {
      virtualAccountId: { type: String, default: null },
      upiHandle: { type: String, default: null },
      virtualAccountNumber: { type: String, default: null },
      qrImage: { type: String, default: null },
      qrPdf: { type: String, default: null },
      name: { type: String, default: null },
      accountNumber: { type: String, default: null },
      ifsc: { type: String, default: null },
      generatedAt: { type: Date, default: null },
      settlement: { type: String, default: 'ICCHHAMATI_MAIN_WALLET' },
    },
  },
  { timestamps: true }
);

// The bcrypt hash must never reach an API response.
retailerSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.password;
    return ret;
  },
});

retailerSchema.pre('save', async function () {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, 10);
});

const Retailer = mongoose.model('Retailer', retailerSchema);
export default Retailer;
