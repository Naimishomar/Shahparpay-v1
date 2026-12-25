export type UserRole = 'admin' | 'distributor' | 'retailer';

export interface User {
  id: string;
  _id?: string;
  role: UserRole;
  code?: string;
  retailerId?: string;
  distributorId?: string | { distributorId?: string; name?: string };
  adminId?: string;
  name: string;
  email: string;
  contactNumber?: string;
  profilePicture?: string;
  isMerchantKycComplete?: boolean;
  /** Icchhamati AEPS onboarding: the step last seen, see aepsStepLabel. */
  icchhamatiAeps?: { outletId?: string | null; step?: string | null; stepAt?: string | null } | null;
  activeAepsPipes?: string[];
  aadhaarNumber?: string;
  aadhaarPicture?: string;
  panNumber?: string;
  panPicture?: string;
  dob?: string;
  /** Services this retailer's distributor has switched off (see constants/services). */
  disabledServices?: string[];
  /** AEPS provider the retailer is onboarded with; absent means PaySprint. */
  aepsProvider?: 'paysprint' | 'icchhamati' | 'fingpay' | 'both';
  businessName?: string;
  businessAddress?: string;
  gstNumber?: string;
  isActive?: boolean;
  address?: {
    city?: string;
    landmark?: string;
    district?: string;
    state?: string;
  };
  createdAt?: string;
  /** Self-signed-up retailers wait for an admin; missing means approved. */
  verificationStatus?: 'pending' | 'approved' | 'rejected';
  /** The admin's reason when rejected. */
  verificationNote?: string;
  signupSource?: string;
  /** Set once a self signup's ₹99 onboarding charge is paid. */
  signupFeePaidAt?: string | null;
}

export interface AuthState {
  user: User | null;
  token: string | null;
  isInitializing: boolean;
  login: (token: string, user: User, refreshToken?: string) => Promise<void>;
  logout: (everywhere?: boolean) => Promise<void>;
  checkSession: () => Promise<void>;
  /** Admin's name while the admin is signed in as a retailer or distributor. */
  impersonatedBy: string | null;
  startImpersonation: (token: string, user: User) => Promise<void>;
  stopImpersonation: () => Promise<void>;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  requireOtp?: boolean;
}

export interface WalletBalances {
  aepsBalance: number;
  mainBalance: number;
  adminBalance: number;
  /** The retailer's provider; their wallets go by Trade / Utility or AEPS / Main. */
  provider?: 'paysprint' | 'icchhamati' | 'fingpay' | null;
}

export interface DashboardStats {
  DMT: number;
  RECHARGE: number;
  AEPS_WITHDRAWAL: number;
  AEPS_SETTLEMENT: number;
  BILL_PAYMENT: number;
  WALLET_TOPUP: number;
  TotalCommission: number;
  TotalCustomers: number;
  TotalTransactionsAmount: number;
}

export interface RecentSale {
  id: string;
  service: string;
  name: string;
  amount: string;
  status: 'SUCCESS' | 'FAILED' | 'PENDING';
  date: string;
  details?: string;
}

export interface MenuItem {
  name: string;
  url: string;
  icon: string;
  subItems?: MenuItem[];
}

export interface NavigationParams {
  RetailerStack: {
    Dashboard: undefined;
    AEPS: undefined;
    AepsSettlement: undefined;
    UpiCashWithdrawal: undefined;
    CommissionSlab: undefined;
    PAN: undefined;
    LeadGeneration: undefined;
    ITR: undefined;
    DMT: undefined;
    Recharge: undefined;
    BBPS: undefined;
    FundRequest: undefined;
    AddMoney: undefined;
    BiometricSupport: undefined;
    PipeStatus: undefined;
    PaysprintWallet: undefined;
    Profile: undefined;
    KycStatus: undefined;
    Reports: {
      Ledger: undefined;
      Aeps: undefined;
      Dmt: undefined;
      Payout: undefined;
      Upi: undefined;
      Pan: undefined;
      Itr: undefined;
      LeadGeneration: undefined;
      WalletLedger: undefined;
    };
  };
  AdminStack: {
    AdminPortal: undefined;
    Distributors: undefined;
    FundRequests: undefined;
    Create: undefined;
    Commissions: undefined;
    Ledger: undefined;
    Profile: undefined;
  };
  DistributorStack: {
    DistributorPortal: undefined;
    Retailers: undefined;
    FundRequests: undefined;
    Create: undefined;
    Profile: undefined;
  };
  AuthStack: {
    Login: undefined;
    Landing: undefined;
  };
}

export interface DrawerItem {
  label: string;
  icon: string;
  route: string;
  subItems?: DrawerItem[];
}

export interface ScreenProps {
  navigation: any;
  route: any;
}
