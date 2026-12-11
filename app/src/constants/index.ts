export const INDIAN_STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
];

/**
 * Exact values PaySprint's `activate_merchant` accepts for
 * `nature_of_bussiness` (bank5 only). The backend rejects anything else, so
 * this list must stay in step with NATURE_OF_BUSINESS_OPTIONS in
 * backend/src/controllers/aepsPayment.controller.js.
 */
export const NATURE_OF_BUSINESS = [
  'Agriculture',
  'Antique Dealer',
  'Arms Dealer',
  'Art Dealer',
  'Banking',
  'Mobility',
  'Barber',
  'Parlour',
  'Salon',
  'Bullion Dealer and Jeweller',
  'Casino',
  'Gaming Application',
  'Educational Institute',
  'Financial Institution',
  'Healthcare',
  'Pharma',
  'Import And Export Trader',
  'Law',
  'Accountancy firm',
  'Liquor',
  'Manufacturing',
  'Marketing including Multi-level Marketing',
  'Media',
  'Pawn Shop',
  'Money Lender',
  'Money Changer',
  'Real Estate',
  'Restaurant and Hospitality',
  'Retail Shop',
  'Service Provider',
  'Small vendor',
  'Kirana shop',
  'Stock Trading',
  'Brokerage',
  'Transport',
  'Logistics',
  'Wholesale Trading',
  'Others',
];

/** Every AEPS pipe the backend can onboard, in the order PaySprint lists them. */
export const AEPS_PIPES = [
  { key: 'bank2', label: 'Bank 2' },
  { key: 'bank3', label: 'Bank 3' },
  { key: 'bank4', label: 'Bank 4 (City Union)' },
  { key: 'bank5', label: 'Bank 5' },
  { key: 'bank6', label: 'Bank 6' },
];

/** Icchhamati: AEPS withdrawals and Aadhaar Pay above this need a customer OTP first. */
export const AEPS_OTP_THRESHOLD = 4000;

/** Icchhamati caps a single AEPS transaction at this amount. */
export const AEPS_MAX_WITHDRAWAL = 10000;

/** PaySprint: cash withdrawals above this need a customer OTP first. */
export const PAYSPRINT_AEPS_OTP_THRESHOLD = 4000;

export interface MenuEntry {
  name: string;
  route: string;
  icon: string; // MaterialCommunityIcons name
  /** Short line shown under the name in the Services grid. */
  hint?: string;
  group?: string;
}

export interface TabEntry {
  key: string;
  name: string;
  route: string;
  icon: string;
  iconActive: string;
  /** Drawn as the raised centre button. */
  raised?: boolean;
}

/**
 * Bottom navigation: five top-level destinations, the platform maximum.
 * Everything else lives one level down under Services or Reports, so the bar
 * never carries sub-navigation.
 *
 * Withdraw is not a tab: it is the wallet card's own button on Home. Profile
 * is not a tab either: it opens as a full-screen drawer from Home's avatar.
 */
export const RETAILER_TABS: TabEntry[] = [
  // Ionicons names: BHIM's nav uses thin line glyphs.
  { key: 'home', name: 'Home', route: 'Dashboard', icon: 'home-outline', iconActive: 'home' },
  { key: 'services', name: 'Services', route: 'Services', icon: 'grid-outline', iconActive: 'grid' },
  // Centre slot: the raised orange button, BHIM's scan position.
  { key: 'aeps', name: 'AEPS', route: 'AEPS', icon: 'finger-print', iconActive: 'finger-print', raised: true },
  { key: 'reports', name: 'History', route: 'Reports', icon: 'time-outline', iconActive: 'time' },
  { key: 'support', name: 'Help', route: 'Support', icon: 'help-circle-outline', iconActive: 'help-circle' },
];

export const ADMIN_TABS: TabEntry[] = [
  { key: 'home', name: 'Overview', route: 'AdminPortal', icon: 'view-dashboard-outline', iconActive: 'view-dashboard' },
  { key: 'reports', name: 'Reports', route: 'Reports', icon: 'chart-box-outline', iconActive: 'chart-box' },
  { key: 'support', name: 'Support', route: 'Support', icon: 'headset', iconActive: 'headset' },
];

export const DISTRIBUTOR_TABS: TabEntry[] = [
  { key: 'home', name: 'Overview', route: 'DistributorPortal', icon: 'view-dashboard-outline', iconActive: 'view-dashboard' },
  { key: 'retailers', name: 'Retailers', route: 'DistributorRetailers', icon: 'store-outline', iconActive: 'store' },
  { key: 'reports', name: 'Reports', route: 'Reports', icon: 'chart-box-outline', iconActive: 'chart-box' },
  { key: 'support', name: 'Support', route: 'Support', icon: 'headset', iconActive: 'headset' },
];

/** Services grid — every route must also be registered in AppNavigator. */
export const SERVICE_ITEMS: MenuEntry[] = [
  { name: 'AEPS', route: 'AEPS', icon: 'fingerprint', hint: 'Aadhaar banking', group: 'Banking' },
  { name: 'MATM', route: 'MATM', icon: 'credit-card-outline', hint: 'Micro ATM withdrawal', group: 'Banking' },
  { name: 'DMT', route: 'DMT', icon: 'bank-transfer', hint: 'Money transfer', group: 'Banking' },
  { name: 'UPI Cash Withdrawal', route: 'UpiCashWithdrawal', icon: 'qrcode-scan', hint: 'Customer pays by UPI QR', group: 'Banking' },

  { name: 'Recharge', route: 'Recharge', icon: 'cellphone', hint: 'Mobile & DTH', group: 'Payments' },
  { name: 'BBPS', route: 'BBPS', icon: 'receipt', hint: 'Utility bills', group: 'Payments' },
  // Add Money (Razorpay) hidden for now; uncomment to bring it back.
  // { name: 'Add Money', route: 'AddMoney', icon: 'qrcode-plus', hint: 'Top up instantly by UPI', group: 'Payments' },
  { name: 'Fund Request', route: 'FundRequest', icon: 'hand-coin-outline', hint: 'Top up by bank transfer or cash', group: 'Payments' },

  { name: 'PAN Card', route: 'PAN', icon: 'card-account-details-outline', hint: 'PSA & applications', group: 'Government' },
  { name: 'TaxSuite Filing', route: 'ITR', icon: 'file-document-outline', hint: 'Income tax returns', group: 'Government' },
  { name: 'Lead Generation', route: 'LeadGeneration', icon: 'account-plus-outline', hint: 'Loans & cards', group: 'Government' },

  { name: 'Commission Slab', route: 'CommissionSlab', icon: 'percent-outline', hint: 'What you earn on every service', group: 'Account' },
  { name: 'AEPS Wallet Settlement', route: 'PaysprintWallet', icon: 'wallet-outline', hint: 'Settle to bank, move to Main', group: 'Banking' },
  { name: 'KYC Status', route: 'KycStatus', icon: 'shield-check-outline', hint: 'PaySprint verification', group: 'Account' },
  { name: 'Support Center', route: 'Support', icon: 'headset', hint: 'Raise an issue', group: 'Account' },
];

/** Report destinations. `type` filters /api/dashboard/recent-transactions. */
export interface ReportEntry {
  name: string;
  route: string;
  icon: string;
  hint: string;
  /** Transaction type prefix the report filters on, when it uses that endpoint. */
  type?: string;
}

export const REPORT_ITEMS: ReportEntry[] = [
  // Same names and order as the web sidebar's Reports group (app-sidebar.tsx).
  { name: 'Ledgar', route: 'WalletLedgerReport', icon: 'notebook-outline', hint: 'Every credit and debit' },
  { name: 'All Reports', route: 'LedgerReport', icon: 'file-document-multiple-outline', hint: 'View your comprehensive transaction history and balances.' },
  { name: 'AEPS Reports', route: 'AepsReport', icon: 'fingerprint', hint: 'View your Aadhaar Enabled Payment System transactions.', type: 'AEPS' },
  { name: 'AEPS Cash Deposit Reports', route: 'CashDepositReport', icon: 'cash-plus', hint: 'Cash deposits into customer bank accounts, with refunds.', type: 'AEPS_DEPOSIT' },
  { name: 'DMT Reports', route: 'DmtReport', icon: 'bank-transfer', hint: 'View your Domestic Money Transfer transactions.', type: 'DMT' },
  { name: 'Payout Reports', route: 'PayoutReport', icon: 'cash-fast', hint: 'View your Direct Payout settlements and transfers.', type: 'AEPS_SETTLEMENT' },
  { name: 'PAN Reports', route: 'PanReport', icon: 'card-account-details-outline', hint: 'View all PAN Card service transactions (Biometric, Standard & eSevaTech).' },
  { name: 'ITR Reports', route: 'ItrReport', icon: 'file-document-outline', hint: 'View all Income Tax Return filings and transactions.' },
  { name: 'Lead Generation Reports', route: 'LeadReport', icon: 'account-plus-outline', hint: 'View all generated leads and track their application status.' },
  { name: 'Recharge Reports', route: 'RechargeReport', icon: 'cellphone', hint: 'Mobile prepaid and DTH recharge transactions and retailer commissions.', type: 'RECHARGE' },
  { name: 'BBPS Reports', route: 'BbpsReport', icon: 'receipt', hint: 'Bill payment transactions, statuses, amounts, and retailer commissions.', type: 'BILL_PAYMENT' },
  { name: 'Collect Payment Reports', route: 'CollectReport', icon: 'link-variant', hint: 'Payments collected by link and QR, with their statuses and amounts.', type: 'PG_COLLECTION' },
];

/**
 * The transaction buckets `/api/dashboard/retailer` reports on, in the order
 * they are drawn everywhere (donut arcs, stacked bar, metric grid) so a colour
 * always means the same service.
 */
export const SERVICE_METRICS: { key: string; label: string; icon: string }[] = [
  { key: 'AEPS_WITHDRAWAL', label: 'AEPS', icon: 'fingerprint' },
  { key: 'DMT', label: 'Money transfer', icon: 'bank-transfer' },
  { key: 'RECHARGE', label: 'Recharge', icon: 'cellphone' },
  { key: 'BILL_PAYMENT', label: 'Bill payments', icon: 'receipt' },
  { key: 'AEPS_SETTLEMENT', label: 'Payouts', icon: 'cash-fast' },
  { key: 'WALLET_TOPUP', label: 'UPI collected', icon: 'qrcode' },
];

export const API_ENDPOINTS = {
  auth: {
    login: '/api/auth/login',
    verifyOtp: '/api/auth/verify-login-otp',
    logout: '/api/auth/logout',
    refreshToken: '/api/auth/refresh-token',
    sendVerificationOtp: '/api/auth/send-verification-otp',
    sendPasswordOtp: '/api/auth/send-password-otp',
    verifyEmailOtp: '/api/auth/verify-email-otp',
    updateProfile: '/api/auth/update-profile',
    changePassword: '/api/auth/change-password',
    paysprintOnboardUrl: '/api/auth/paysprint/get-onboard-url',
    paysprintUpdateKyc: '/api/auth/paysprint/update-kyc-status',
    aadhaarSendOtp: '/api/auth/paysprint/aadhaar/send-otp',
    aadhaarVerifyOtp: '/api/auth/paysprint/aadhaar/verify-otp',
    verifyPan: '/api/auth/paysprint/pan/verify',
    createRetailer: '/api/auth/create-retailer',
    signupRetailer: '/api/auth/signup-retailer',
    signupFeeQr: '/api/auth/signup-fee/qr',
    signupFeeStatus: '/api/auth/signup-fee/status', // append /:transactionId
    aadhaarAddress: '/api/auth/aadhaar-address',
    createDistributor: '/api/auth/create-distributor',
  },
  wallet: {
    balance: '/api/wallet/balance',
    setPin: '/api/wallet/set-pin',
    changePin: '/api/wallet/change-pin',
    transfer: '/api/wallet/transfer',
    history: '/api/wallet/history',
    ledger: '/api/wallet/ledger',
  },
  dashboard: {
    retailer: '/api/dashboard/retailer',
    recentTransactions: '/api/dashboard/recent-transactions',
    commissionByDay: '/api/dashboard/commission-by-day',
  },
  aeps: {
    merchantStatus: '/api/aeps/merchant-status',
    pipesVerify: '/api/aeps/pipes/verify',
    onboardingPlan: '/api/aeps/onboarding/plan',
    pidOptions: '/api/aeps/get-pid-options',
    banks: '/api/aeps/banks',
    balanceEnquiry: '/api/aeps/balance-enquiry',
    initiateOtp: '/api/aeps/initiate-otp',
    cashWithdrawal: '/api/aeps/cash-withdrawal',
    cashDeposit: '/api/aeps/cash-deposit',
    aadhaarPay: '/api/aeps/aadhaar-pay',
    miniStatement: '/api/aeps/mini-statement',
    txnStatus: '/api/aeps/txn-status',
    kycSendOtp: '/api/aeps/kyc/send-otp',
    kycResendOtp: '/api/aeps/kyc/resend-otp',
    kycVerifyOtp: '/api/aeps/kyc/verify-otp',
    kycActivate: '/api/aeps/kyc/activate-merchant',
    dailyAuth: '/api/aeps/daily-auth',
  },
  // Icchhamati (Fingpay) AEPS.
  // A PaySprint retailer's AEPS -> Main transfer and PaySprint payout settlement.
  psWallet: {
    transfer: '/api/aeps/paysprint-wallet/transfer',
    history: '/api/aeps/paysprint-wallet/history',
    banks: '/api/aeps/paysprint-wallet/banks',
    banksSync: '/api/aeps/paysprint-wallet/banks/sync',
    bankDocument: '/api/aeps/paysprint-wallet/banks/document',
    settleConfig: '/api/aeps/paysprint-wallet/settle/config',
    settle: '/api/aeps/paysprint-wallet/settle',
    settleStatus: '/api/aeps/paysprint-wallet/settle/status',
  },
  icchAeps: {
    status: '/api/aeps/icchhamati/status',
    states: '/api/aeps/icchhamati/states',
    settlementBanks: '/api/aeps/icchhamati/settlement-banks',
    register: '/api/aeps/icchhamati/register',
    shopImage: '/api/aeps/icchhamati/shop-image',
    videoKyc: '/api/aeps/icchhamati/video-kyc',
    onboard: '/api/aeps/icchhamati/onboard',
    ekycSendOtp: '/api/aeps/icchhamati/ekyc/send-otp',
    ekycVerifyOtp: '/api/aeps/icchhamati/ekyc/verify-otp',
    ekycBiometric: '/api/aeps/icchhamati/ekyc/biometric',
    twoFactor: '/api/aeps/icchhamati/2fa',
    device: '/api/aeps/icchhamati/device',
    banks: '/api/aeps/icchhamati/banks',
    txnOtp: '/api/aeps/icchhamati/txn-otp',
    transaction: '/api/aeps/icchhamati/transaction',
    upiCwInitiate: '/api/aeps/icchhamati/upicw/initiate',
    upiCwStatus: '/api/aeps/icchhamati/upicw/status',
    upiCwHistory: '/api/aeps/icchhamati/upicw/history',
  },
  settlement: {
    savedBanks: '/api/settlement/saved-banks',
    syncBanks: '/api/settlement/sync-banks',
    addBank: '/api/settlement/add-bank',
    bankOtp: '/api/settlement/bank-otp',
    bankVerify: '/api/settlement/bank-verify',
    bankDeleteOtp: '/api/settlement/bank-delete-otp',
    deleteBank: '/api/settlement/bank', // append /:id
    accountStatus: '/api/settlement/account-status', // append /:id
    initiate: '/api/settlement/initiate',
    status: '/api/settlement/status',
    history: '/api/settlement/history',
    uploadDocument: '/api/settlement/upload-document',
  },
  dmt: {
    beneficiaryFetch: '/api/dmt/beneficiary/fetch',
    beneficiaryAdd: '/api/dmt/beneficiary/add',
    beneficiaryOtp: '/api/dmt/beneficiary/otp',
    beneficiaryDeleteOtp: '/api/dmt/beneficiary/delete-otp',
    beneficiaryVerify: '/api/dmt/beneficiary/verify',
    beneficiaryDelete: '/api/dmt/beneficiary/delete',
    transfer: '/api/dmt/transfer',
    status: '/api/dmt/status', // append /:transactionId
    history: '/api/dmt/history',
  },
  recharge: {
    operators: '/api/recharge/operators', // append /:type
    circles: '/api/recharge/circles',
    billCategories: '/api/recharge/bill-categories',
    browsePlan: '/api/recharge/browse-plan',
    fetchBill: '/api/recharge/fetch-bill',
    doRecharge: '/api/recharge/do-recharge',
    history: '/api/recharge/history',
    status: '/api/recharge/status', // append /:transid
  },
  collect: {
    order: '/api/collect/order',
    verify: '/api/collect/verify',
    history: '/api/collect/history',
  },
  topup: {
    qr: '/api/topup/qr',
    history: '/api/topup/history',
    status: '/api/topup/status', // append /:transactionId
  },
  pan: {
    // Biometric PSA (BharatPays)
    myPsaStatus: '/api/pan/my-psa-status',
    registerBioPsa: '/api/pan/register-bio-psa',
    buyCoupons: '/api/pan/buy-coupons',
    setPsaId: '/api/pan/set-psa-id',
    syncPsaStatus: '/api/pan/sync-psa-status',
    // Standard PSA (BharatPays)
    myStdPsaStatus: '/api/pan/my-std-psa-status',
    registerStdPsa: '/api/pan/register-std-psa',
    updateStdPsa: '/api/pan/update-std-psa',
    buyStdCoupons: '/api/pan/buy-std-coupons',
    stdPsaPassword: '/api/pan/std-psa-password',
    // eSeva PAN
    esevaApplyService: '/api/pan/eseva/apply-service',
    esevaApplyCoupon: '/api/pan/eseva/apply-coupon',
    esevaServiceStatus: '/api/pan/eseva/service-status',
    esevaCouponStatus: '/api/pan/eseva/coupon-status',
    esevaHistory: '/api/pan/eseva/history',
    esevaMyPsa: '/api/pan/eseva/my-psa',
  },
  itr: {
    launch: '/api/itr/launch',
    history: '/api/itr/history',
  },
  lead: {
    generate: '/api/lead/generate',
    status: '/api/lead/status', // append /:refid
    history: '/api/lead/history',
  },
  fundRequest: {
    create: '/api/fund-request/create',
    retailer: '/api/fund-request/retailer',
    distributor: '/api/fund-request/distributor',
    update: '/api/fund-request/update',
    distributorCreate: '/api/fund-request/distributor/create',
    distributorMine: '/api/fund-request/distributor/mine',
    admin: '/api/fund-request/admin',
    adminUpdate: '/api/fund-request/admin/update',
    delete: '/api/fund-request/delete', // append /:id
  },
  matm: {
    // PaySprint (Fino) SDK launch parameters and status; /request serves both providers.
    config: '/api/matm/config',
    status: '/api/matm/status',
    request: '/api/matm/request',
    history: '/api/matm/history',
    sdk: '/api/matm/sdk',
  },
  notifications: {
    list: '/api/notifications',
    ticker: '/api/notifications/ticker',
    read: '/api/notifications', // append /:id/read
  },
  support: {
    tickets: '/api/support',
  },
  distributor: {
    stats: '/api/distributor/stats',
    retailers: '/api/distributor/retailers', // append /:id to update
    profile: '/api/distributor/profile',
  },
  admin: {
    stats: '/api/admin/stats',
    distributors: '/api/admin/distributors',
    profile: '/api/admin/profile',
    recentTransactions: '/api/admin/recent-transactions',
  },
};

export const STORAGE_KEYS = {
  token: 'token',
  refreshToken: 'refreshToken',
  user: 'user',
  theme: 'theme',
  /** The admin's own session, parked while they are signed in as someone else. */
  adminSession: 'adminSession',
  selectedPipe: 'selectedPipe',
};

export const DATE_FILTER_OPTIONS = [
  'Today',
  'Yesterday',
  'Last 7 Days',
  'Last 30 Days',
  'This Month',
  'Last Month',
  'Custom Range',
];

export const TRANSACTION_STATUS = {
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  PENDING: 'PENDING',
};

export const KYC_STEPS = {
  WEB_KYC: 'web',
  BIOMETRIC: 'biometric',
};
