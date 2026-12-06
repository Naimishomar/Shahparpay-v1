import { lazy, Suspense, useEffect, type ComponentType, type ReactNode } from 'react'
import { createBrowserRouter, createRoutesFromElements, Route, RouterProvider } from "react-router-dom"
import Landing from "./pages/Landing"
import ServiceGate from "./components/ServiceGate"

import { Toaster } from 'sonner'
import { useAuth } from './context/AuthContext'
import { Navigate, useLocation, Outlet } from 'react-router-dom'
import { usesAepsProvider } from './lib/services'

// Route-level code splitting: only the landing page ships in the initial bundle.
// Each page's loader is kept so they can all be fetched in the background once
// the app is idle; otherwise every first click on a sidebar link waits for a
// download behind a blank screen.
const loaders: (() => Promise<unknown>)[] = []
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function page<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  loaders.push(load)
  return lazy(load)
}
const prefetchPages = () => {
  // One after another, so the background downloads never crowd out the page in use.
  loaders.reduce((chain, load) => chain.then(() => load()).catch(() => {}), Promise.resolve() as Promise<unknown>)
}
const Login = page(() => import("./pages/Login"))

// PaySprint-only pages; a retailer not on PaySprint goes back to /aeps.
const PaysprintOnly = ({ children }: { children: ReactNode }) =>
  usesAepsProvider(useAuth().user, 'paysprint') ? <>{children}</> : <Navigate to="/aeps" replace />
// Icchhamati-only pages (Trade settlement); a PaySprint retailer settles on /aeps/paysprint-wallet.
const IcchhamatiOnly = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth()
  return user?.role === 'retailer' && usesAepsProvider(user, 'paysprint') ? <Navigate to="/aeps/paysprint-wallet" replace /> : <>{children}</>
}
const Signup = page(() => import("./pages/Signup"))
const Layout = page(() => import("./pages/Layout"))
const Dashboard = page(() => import("./pages/Dashboard"))
const AepsSettlement = page(() => import("./pages/AepsSettlement"))
const AepsPage = page(() => import("./pages/AepsPage"))
const PipeStatus = page(() => import("./pages/PipeStatus"))
const PaysprintWallet = page(() => import("./pages/PaysprintWallet"))
const KycStatus = page(() => import("./pages/KycStatus"))
const UpiCashWithdrawal = page(() => import("./pages/UpiCashWithdrawal"))
const CommissionSlab = page(() => import("./pages/CommissionSlab"))
const DMT = page(() => import("./pages/DMT"))
const Recharge = page(() => import("./pages/Recharge"))
const BBPS = page(() => import("./pages/BBPS"))
const FundRequest = page(() => import("./pages/FundRequest"))
// Add Money (Razorpay) hidden for now; uncomment to bring it back.
// const AddMoney = page(() => import("./pages/AddMoney"))
const BiometricSupport = page(() => import("./pages/BiometricSupport"))
const TxnReport = page(() => import("./pages/TxnReport"))
const LeadGenerationReport = page(() => import("./pages/LeadGenerationReport"))

const CollectRedirect = () => {
  const params = new URLSearchParams(useLocation().search)
  params.set('tab', 'online')
  return <Navigate to={`/fund-request?${params}`} replace/>
}
const WalletLedger = page(() => import("./pages/WalletLedger"))
const LeadGeneration = page(() => import("./pages/LeadGeneration"))
const PanCard = page(() => import("./pages/PanCard"))
const ITR = page(() => import("./pages/ITR"))
const AdminPortal = page(() => import("./pages/AdminPortal"))
const DistributorPortal = page(() => import("./pages/DistributorPortal"))
const Contact = page(() => import("./pages/Contact"))
const Commission = page(() => import("./pages/Commission"))
const About = page(() => import("./pages/About"))
const Terms = page(() => import("./pages/Terms"))
const AepsPermission = page(() => import("./pages/AepsPermission"))
const AepsTerms = page(() => import("./pages/AepsTerms"))
const RefundPolicy = page(() => import("./pages/RefundPolicy"))
const PrivacyPolicy = page(() => import("./pages/PrivacyPolicy"))
const RetailerTerms = page(() => import("./pages/RetailerTerms"))
const Profile = page(() => import("./pages/Profile"))
const IcchhamatiMATM = page(() => import("./pages/IcchhamatiMATM"))
const MATM = page(() => import("./pages/MATM"))

// Micro ATM on the retailer's provider.
const MatmPage = () => usesAepsProvider(useAuth().user, 'paysprint') ? <MATM/> : <IcchhamatiMATM/>
const Support = page(() => import("./pages/Support"))
const NotFound = page(() => import("./pages/NotFound"))

/** Shown on every page while the admin is signed in as a retailer or distributor. */
function ImpersonationBanner() {
  const { impersonatedBy, user, stopImpersonation } = useAuth()
  if (!impersonatedBy) return null
  return (
    <div className="sticky top-0 z-[100] flex items-center justify-center gap-3 bg-amber-500 px-4 py-2 text-sm font-semibold text-black">
      <span>Signed in as {user?.name} ({user?.role}) by {impersonatedBy}. Everything you do is logged.</span>
      <button onClick={stopImpersonation} className="rounded-lg bg-black px-3 py-1 text-xs text-white">Back to admin</button>
    </div>
  )
}

function ScrollToTopWrapper() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    // Page-view beacon for the admin's visitor stats. Admin pages are left out so
    // the admin's own browsing never counts. No cookies, so `credentials: 'omit'`.
    if (pathname.startsWith('/admin')) return
    fetch(`${import.meta.env.VITE_BACKEND_URL}/api/track`, {
      method: 'POST', keepalive: true, credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathname, ref: document.referrer }),
    }).catch(() => {})
  }, [pathname])

  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <ImpersonationBanner />
      <Outlet />
    </Suspense>
  )
}

function LandingRoute() {
  const { token } = useAuth()
  if (token) return <Navigate to="/dashboard" replace />
  return <Landing />
}

function LoginRoute() {
  const { token } = useAuth()
  if (token) return <Navigate to="/dashboard" replace />
  return <Login />
}

function SignupRoute() {
  const { token } = useAuth()
  if (token) return <Navigate to="/dashboard" replace />
  return <Signup />
}

/**
 * Signed in: fetches every page in the background shortly after load. Its own
 * component so auth changes re-render only this, not App and its router.
 */
function PrefetchPages() {
  const { token } = useAuth()
  useEffect(() => {
    if (!token) return
    const id = window.setTimeout(prefetchPages, 2000)
    return () => window.clearTimeout(id)
  }, [token])
  return null
}

function App() {
  const router = createBrowserRouter(
    createRoutesFromElements(
      <Route element={<ScrollToTopWrapper />}>
      <Route path="/" element={<LandingRoute />} />
      <Route path="/login" element={<LoginRoute />} />
      <Route path="/signup" element={<SignupRoute />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/commission" element={<Commission />} />
      <Route path="/about" element={<About />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/terms-and-conditions" element={<Terms />} />
      <Route path="/retailer-terms" element={<RetailerTerms />} />
      <Route path="/kyc-status" element={<KycStatus />} />
      <Route path="/aeps-terms" element={<AepsTerms />} />
      <Route path="/aeps-permission" element={<AepsPermission />} />
      <Route path="/refund-policy" element={<RefundPolicy />} />
      <Route path="/privacy-policy" element={<PrivacyPolicy />} />
      <Route element={<Layout/>}>
        {/* Retailer Dashboard */}
        <Route path="/dashboard" element={<Dashboard/>}/>
        
        {/* Admin Routes */}
        <Route path="/admin" element={<AdminPortal/>}/>
        <Route path="/admin/:tab" element={<AdminPortal/>}/>
        
        {/* Distributor Routes */}
        <Route path="/distributor" element={<DistributorPortal/>}/>
        <Route path="/distributor/:tab" element={<DistributorPortal/>}/>
 
        <Route path="/aeps" element={<ServiceGate service="aeps"><AepsPage/></ServiceGate>}/>
        <Route path="/aeps/pipes" element={<PaysprintOnly><PipeStatus/></PaysprintOnly>}/>
        <Route path="/aeps/paysprint-wallet" element={<PaysprintOnly><PaysprintWallet/></PaysprintOnly>}/>
        <Route path="/commission-slab" element={<CommissionSlab/>}/>
        <Route path="/upi-cash-withdrawal" element={<ServiceGate service="aeps"><UpiCashWithdrawal/></ServiceGate>}/>
        <Route path="/aeps-settlement" element={<IcchhamatiOnly><AepsSettlement/></IcchhamatiOnly>}/>
        <Route path="/matm" element={<ServiceGate service="matm"><MatmPage/></ServiceGate>}/>
        <Route path="/dmt" element={<ServiceGate service="dmt"><DMT/></ServiceGate>}/>
        <Route path="/recharge" element={<ServiceGate service="recharge"><Recharge/></ServiceGate>}/>
        <Route path="/bbps" element={<ServiceGate service="bbps"><BBPS/></ServiceGate>}/>
        {/* Collect Payments now lives in Fund Request; old links (and gateway returns) land there. */}
        <Route path="/payments/collect" element={<CollectRedirect/>}/>
        <Route path="/lead-generation" element={<ServiceGate service="lead"><LeadGeneration/></ServiceGate>}/>
        <Route path="/pan" element={<ServiceGate service="pan"><PanCard/></ServiceGate>}/>
        <Route path="/itr" element={<ServiceGate service="itr"><ITR/></ServiceGate>}/>
        
        {/* Reports Routes */}
        <Route path="/reports/ledger" element={<TxnReport key="all" kind="all"/>}/>
        <Route path="/reports/aeps" element={<TxnReport key="aeps" kind="aeps"/>}/>
        <Route path="/reports/aeps-cash-deposit" element={<TxnReport key="cashDeposit" kind="cashDeposit"/>}/>
        <Route path="/reports/dmt" element={<TxnReport key="dmt" kind="dmt"/>}/>
        <Route path="/reports/payout" element={<TxnReport key="payout" kind="payout"/>}/>
        <Route path="/reports/upi-cash-withdrawal" element={<TxnReport key="upiCashWithdrawal" kind="upiCashWithdrawal"/>}/>
        <Route path="/reports/pan" element={<TxnReport key="pan" kind="pan"/>}/>
        <Route path="/reports/itr" element={<TxnReport key="itr" kind="itr"/>}/>
        <Route path="/reports/lead-generation" element={<LeadGenerationReport/>}/>
        <Route path="/reports/recharge" element={<TxnReport key="recharge" kind="recharge"/>}/>
        <Route path="/reports/bbps" element={<TxnReport key="bbps" kind="bbps"/>}/>
        <Route path="/reports/collect" element={<TxnReport key="collect" kind="collect"/>}/>
        <Route path="/reports/wallet-ledger" element={<WalletLedger/>}/>

        <Route path="/fund-request" element={<FundRequest/>}/>
        {/* <Route path="/add-money" element={<AddMoney/>}/> */}
        <Route path="/biometric-support" element={<BiometricSupport/>}/>
        <Route path="/profile" element={<Profile/>}/>
        <Route path="/support" element={<Support/>}/>
      </Route>
      <Route path="*" element={<NotFound />} />
      </Route>
    )
  )
  return (
    <>
    <Toaster theme="dark" position="top-right" />
    <PrefetchPages />
    <RouterProvider router={router} />
    </>
  )
}

export default App
