import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { toast } from 'sonner';
import { ArrowLeft, CheckCircle2, IdCard, Mail, Phone, Store } from 'lucide-react';
import CreateRetailerWizard, { type RetailerForm } from '../components/distributor/CreateRetailerWizard';
import { BTN_PRIMARY, H1, LEAD, WRAP } from '@/components/landing/ui';
import logo from '../assets/logo.png';
import { SignupDemo } from '@/components/landing/AuthDemos';
import ThemeToggle from '@/components/landing/ThemeToggle';
import './landing.css';

/** What the form asks for, so nobody stops halfway to fetch a document. */
const NEEDS = [
    { icon: Mail, label: 'An email and mobile number you can check now' },
    { icon: IdCard, label: 'PAN and Aadhaar, with a clear photo of each' },
    { icon: Store, label: 'Your shop name and address' },
];

const API = import.meta.env.VITE_BACKEND_URL;

const EMPTY: RetailerForm = {
    prefix: 'Mr', firstName: '', lastName: '', email: '', otp: '', contactNumber: '', password: '',
    dob: '', city: '', landmark: '', district: '', state: '',
    businessName: '', businessAddress: '', aadhaarNumber: '', panNumber: '', hasGst: false, gstNumber: '',
    website: '', brandName: '', companyRegisterName: '', supportEmail: '', supportMobile: '',
};
const ADDRESS_KEYS = ['city', 'landmark', 'district', 'state'];

/**
 * Public retailer self signup, as in the app: the distributor's onboarding form
 * with a WhatsApp mobile OTP, posted to /signup-retailer. The account waits for an admin,
 * who approves it and picks the distributor.
 */
const Signup: React.FC = () => {
    const [formData, setFormData] = useState<RetailerForm>(EMPTY);
    // Generated once per visit, the same way the app does.
    const [merchantCode] = useState(() => `RT${Math.floor(100000 + Math.random() * 900000)}`);
    const [aadhaarPicture, setAadhaarPicture] = useState<File | null>(null);
    const [panPicture, setPanPicture] = useState<File | null>(null);
    const [profilePicture, setProfilePicture] = useState<File | null>(null);
    const [otpSent, setOtpSent] = useState(false);
    const [sendingOtp, setSendingOtp] = useState(false);
    const [isMobileVerified, setIsMobileVerified] = useState(false);
    const [verifyingMobile, setVerifyingMobile] = useState(false);
    const [mobileVerificationToken, setMobileVerificationToken] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [message, setMessage] = useState('');
    const [done, setDone] = useState(false);
    const { login } = useAuth();
    const navigate = useNavigate();

    const post = async (path: string, body: unknown) => {
        let res: Response;
        try {
            res = await fetch(`${API}/api/auth/${path}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
        } catch {
            return { success: false, message: 'Could not reach the server. Check your connection and try again.' };
        }
        try {
            const data = await res.json();
            if (!res.ok && data?.success !== false) {
                return { success: false, message: data?.message || `Request failed (HTTP ${res.status}).` };
            }
            return data;
        } catch {
            return { success: false, message: `Server returned HTTP ${res.status} without a readable response.` };
        }
    };

    const sendOtp = async () => {
        setSendingOtp(true);
        const data = await post('signup/send-mobile-otp', { contactNumber: formData.contactNumber });
        setSendingOtp(false);
        if (data.success) {
            setOtpSent(true);
            toast.success('OTP sent to your WhatsApp');
        } else toast.error(data.message || 'Could not send the OTP');
    };

    const verifyMobile = async () => {
        setVerifyingMobile(true);
        const data = await post('signup/verify-mobile-otp', { contactNumber: formData.contactNumber, otp: formData.otp });
        setVerifyingMobile(false);
        if (data.success) {
            setIsMobileVerified(true);
            setMobileVerificationToken(data.mobileVerificationToken);
            toast.success('Mobile number verified');
        } else toast.error(data.message || 'Invalid OTP');
    };

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!isMobileVerified || !mobileVerificationToken) return toast.error('Verify your mobile number first.');
        if (!aadhaarPicture || !panPicture) return toast.error('Upload the Aadhaar and PAN photos.');

        const data = new FormData();
        Object.entries(formData).forEach(([key, value]) => {
            if (!ADDRESS_KEYS.includes(key) && key !== 'otp') data.append(key, String(value));
        });
        data.append('address', JSON.stringify(Object.fromEntries(ADDRESS_KEYS.map((k) => [k, formData[k]]))));
        data.append('disabledServices', '[]');
        data.append('merchantCode', merchantCode);
        data.append('mobileVerificationToken', mobileVerificationToken);
        data.append('aadhaarPicture', aadhaarPicture);
        data.append('panPicture', panPicture);
        if (profilePicture) data.append('profilePicture', profilePicture);

        setIsLoading(true);
        setMessage('Creating your account…');
        try {
            const res = await fetch(`${API}/api/auth/signup-retailer`, { method: 'POST', body: data });
            const json = await res.json();
            if (json.success) {
                setMessage('Account created successfully.');
                // Signed straight in: the pending screen is where the ₹99 onboarding charge is paid.
                if (json.token) {
                    login(json.token, { ...json.user, role: json.role }, json.refreshToken);
                    navigate('/dashboard');
                    return;
                }
                setDone(true);
            } else {
                setMessage(json.message || 'Could not create the account.');
                toast.error(json.message || 'Could not create the account.');
            }
        } catch {
            setMessage('Could not reach the server. Check your connection and try again.');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="landing-page min-h-screen">
            <header className="border-b border-[var(--lp-border)]">
                <div className={`${WRAP} flex h-16 items-center justify-between`}>
                    <Link to="/" aria-label="Shahparpay home">
                        <img src={logo} alt="Shahparpay" className="lp-logo h-8 w-auto object-contain sm:h-9" />
                    </Link>
                    <div className="flex items-center gap-3">
                        <p className="text-sm text-[var(--lp-fg-2)]">
                            <span className="hidden sm:inline">Already have an account? </span>
                            <Link to="/login" className="text-[var(--lp-accent-ink)] hover:underline">Sign in</Link>
                        </p>
                        <ThemeToggle />
                    </div>
                </div>
            </header>

            {done ? (
                <main className={`${WRAP} py-20 sm:py-28`}>
                    <div className="mx-auto max-w-lg text-center" role="status">
                        <CheckCircle2 aria-hidden strokeWidth={1.5} className="mx-auto size-10 text-[var(--lp-positive)]" />
                        <h1 className={`${H1} mt-6`}>Account created</h1>
                        <p className={`${LEAD} mt-4`}>
                            An admin will verify your details. Sign in with your email and password to check the status.
                        </p>
                        <Link to="/login" className={`${BTN_PRIMARY} mt-10`}>
                            <ArrowLeft aria-hidden strokeWidth={1.5} className="size-4" /> Back to sign in
                        </Link>
                    </div>
                </main>
            ) : (
                <main>
                    <section className="border-b border-[var(--lp-border)]">
                        <div className={`${WRAP} grid gap-10 py-12 sm:py-16 lg:grid-cols-12 lg:items-center`}>
                            <div className="lg:col-span-6">
                                <p className="lp-eyebrow">Retailer signup</p>
                                <h1 className={`${H1} mt-3`}>Open your banking point</h1>
                                <p className={`${LEAD} mt-5 max-w-xl`}>
                                    Four short steps, then a one-time ₹99 onboarding charge by UPI. Your signup goes to an admin for approval only after it is paid.
                                </p>
                                <p className="mt-8 text-sm text-[var(--lp-muted)]">Keep these ready</p>
                                <ul className="mt-3 max-w-xl divide-y divide-[var(--lp-border)] border-y border-[var(--lp-border)]">
                                    {NEEDS.map(({ icon: Icon, label }) => (
                                        <li key={label} className="flex h-12 items-center gap-3 text-[15px] text-[var(--lp-fg)]">
                                            <Icon aria-hidden strokeWidth={1.5} className="size-[18px] shrink-0 text-[var(--lp-muted)]" /> {label}
                                        </li>
                                    ))}
                                </ul>
                                <p className="mt-3 flex items-center gap-2 text-sm text-[var(--lp-fg-2)]">
                                    <Phone aria-hidden strokeWidth={1.5} className="size-4 text-[var(--lp-muted)]" /> Stuck? Call <a href="tel:+918240039776" className="lp-figure text-[var(--lp-fg)] hover:text-[var(--lp-accent-ink)]">+91 8240039776</a>
                                </p>
                            </div>
                            <div className="lg:col-span-6">
                                <SignupDemo />
                            </div>
                        </div>
                    </section>

                    <section className="lp-band py-10 sm:py-14">
                        <div className={WRAP}>
                            <CreateRetailerWizard
                                self
                                formData={formData}
                                setFormData={setFormData}
                                parentName=""
                                merchantCode={merchantCode}
                                aadhaarPicture={aadhaarPicture} setAadhaarPicture={setAadhaarPicture}
                                panPicture={panPicture} setPanPicture={setPanPicture}
                                profilePicture={profilePicture} setProfilePicture={setProfilePicture}
                                mobileOtpSent={otpSent}
                                sendingMobileOtp={sendingOtp}
                                isMobileVerified={isMobileVerified}
                                verifyingMobile={verifyingMobile}
                                onSendMobileOtp={sendOtp}
                                onVerifyMobile={verifyMobile}
                                onResetMobile={() => {
                                    setOtpSent(false);
                                    setIsMobileVerified(false);
                                    setMobileVerificationToken('');
                                    setFormData({ ...formData, otp: '' });
                                }}
                                isLoading={isLoading}
                                message={message}
                                onSubmit={submit}
                            />
                        </div>
                    </section>
                </main>
            )}
        </div>
    );
};

export default Signup;
