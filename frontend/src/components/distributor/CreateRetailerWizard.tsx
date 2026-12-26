import { useRef, useState } from 'react';
import {
    ArrowLeft, ArrowRight, BadgeCheck, Building2, Check, CheckCircle2, FileImage, Globe, IdCard, Loader2, Mail,
    Package, Pencil, ShieldCheck, Upload, User, UserPlus, X,
} from 'lucide-react';
import { CARD, INPUT, LABEL, PRIMARY_BUTTON, SECONDARY_BUTTON, SILVER_TILE } from './shared';
import { BTN_PRIMARY, BTN_SECONDARY, INPUT as LP_INPUT } from '../landing/ui';
import { Roll, Slot } from '../landing/motion';
import { PageHeader } from './ui';
import { INDIAN_STATES } from '../../constants';
import { useAuth } from '../../context/AuthContext';
import { SERVICES } from '../../lib/services';

export type RetailerForm = Record<string, string | boolean>;

// One Yes/No per service the retailer UI offers; stored in the form as `svc_<key>`.
const PACKAGES = SERVICES.map((s) => [`svc_${s.key}`, s.label, s.hint] as const);
const PACKAGE_OPTIONS = [['Yes', 'Yes'], ['No', 'No']] as const;

const RETAILER_STEPS = [
    { title: 'Account', hint: 'Who they are and how they sign in', icon: User },
    { title: 'KYC & business', hint: 'Identity documents and shop address', icon: IdCard },
    { title: 'Services & branding', hint: 'What they can use', icon: Package },
    { title: 'Review', hint: 'Check everything, then create', icon: BadgeCheck },
] as const;
// A distributor has no per-service switches; step 3 is branding only.
const DISTRIBUTOR_STEPS = RETAILER_STEPS.map((st, i) => (i === 2 ? { ...st, title: 'Branding', hint: 'Optional extras' } : st));


/*
 * The public signup page (`self`) uses the site's own controls: 48px fields with a
 * hairline and a 10px radius, a solid primary, a secondary with a visible surface.
 * The portal keeps its own look.
 */
const PUBLIC = {
    input: LP_INPUT.replace('mt-2 ', ''),
    primary: BTN_PRIMARY,
    secondary: `${BTN_SECONDARY} whitespace-nowrap disabled:opacity-50`,
    card: 'rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-card)] p-6 sm:p-8',
    prefix: 'flex flex-none items-center rounded-l-[10px] border border-r-0 border-[var(--lp-border-strong)] bg-[var(--lp-surface)] px-3.5 text-[15px] text-[var(--lp-fg-2)]',
};
const PORTAL = {
    input: INPUT,
    primary: PRIMARY_BUTTON,
    secondary: SECONDARY_BUTTON,
    card: CARD,
    prefix: 'flex items-center rounded-l-xl border border-r-0 bg-muted px-3 text-sm text-muted-foreground',
};

const AADHAAR = /^\d{12}$/;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
const MOBILE = /^[6-9]\d{9}$/;

const Field = ({ label, required, error, hint, children, className = '' }: {
    label: string; required?: boolean; error?: string; hint?: string; children: React.ReactNode; className?: string;
}) => (
    <div className={`space-y-1.5 ${className}`}>
        <label className="text-sm font-medium text-foreground">
            {label} {required && <span className="text-red-500">*</span>}
        </label>
        {children}
        {error ? <p className="text-xs text-red-600 dark:text-red-400">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
);

/** Drop-zone style picker with an image preview, so a wrong photo is caught before upload. */
const FilePicker = ({ label, file, onChange, required, error, compact }: {
    label: string; file: File | null; onChange: (f: File | null) => void; required?: boolean; error?: string;
    /** One field-height row, so it sits level with the inputs beside it. */
    compact?: boolean;
}) => {
    const preview = file && file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
    if (compact) return (
        <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">{label} {required && <span className="text-red-500">*</span>}</p>
            {file ? (
                <div className="flex h-12 items-center gap-3 rounded-[10px] border border-[var(--lp-border-strong)] bg-[var(--lp-card)] pl-1.5 pr-1">
                    <div className="size-9 flex-none overflow-hidden rounded-[7px] bg-[var(--lp-surface)]">
                        {preview ? <img src={preview} alt="" className="size-full object-cover" onLoad={() => URL.revokeObjectURL(preview)} /> : <FileImage className="m-2.5 size-4 text-muted-foreground" />}
                    </div>
                    <p className="min-w-0 flex-1 truncate text-sm">{file.name}</p>
                    <span className="lp-figure flex-none text-xs text-muted-foreground">{(file.size / 1024).toFixed(0)} KB</span>
                    <button type="button" onClick={() => onChange(null)} className="flex size-10 flex-none items-center justify-center rounded-lg text-muted-foreground hover:bg-[var(--lp-surface)] hover:text-foreground" aria-label={`Remove ${label}`}>
                        <X size={16} />
                    </button>
                </div>
            ) : (
                <label className={`flex h-12 cursor-pointer items-center gap-2.5 rounded-[10px] border border-dashed bg-[var(--lp-card)] px-4 text-sm transition-colors hover:bg-[var(--lp-surface)] ${error ? 'border-red-500/60' : 'border-[var(--lp-border-strong)]'}`}>
                    <Upload className="size-4 flex-none text-muted-foreground" />
                    <span>Choose a photo</span>
                    <span className="ml-auto text-xs text-muted-foreground">JPG or PNG</span>
                    <input type="file" accept="image/*" className="sr-only" onChange={(e) => onChange(e.target.files?.[0] || null)} />
                </label>
            )}
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
    );
    return (
        <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">{label} {required && <span className="text-red-500">*</span>}</p>
            {file ? (
                <div className="relative flex items-center gap-3 rounded-xl border bg-background p-2.5 shadow-sm">
                    <div className="h-14 w-20 shrink-0 overflow-hidden rounded-lg border bg-muted">
                        {preview ? <img src={preview} alt="" className="h-full w-full object-cover" onLoad={() => URL.revokeObjectURL(preview)} /> : <FileImage className="m-auto mt-4 h-5 w-5 text-muted-foreground" />}
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{file.name}</p>
                        <p className="text-xs text-muted-foreground">{(file.size / 1024).toFixed(0)} KB</p>
                    </div>
                    <button type="button" onClick={() => onChange(null)} className="rounded-full p-1.5 text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10" aria-label={`Remove ${label}`}>
                        <X size={16} />
                    </button>
                </div>
            ) : (
                <label className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed bg-background px-4 py-5 text-center transition hover:border-zinc-400 hover:bg-black/[0.02] dark:hover:bg-white/[0.03] ${error ? 'border-red-500/60' : ''}`}>
                    <div className={`rounded-xl p-2 ${SILVER_TILE}`}><Upload className="h-4 w-4" /></div>
                    <span className="text-sm font-medium">Click to upload</span>
                    <span className="text-xs text-muted-foreground">JPG or PNG, a clear photo</span>
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => onChange(e.target.files?.[0] || null)} />
                </label>
            )}
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
    );
};

/** The state as INDIAN_STATES spells it; UIDAI writes "west bengal" or "Jammu & Kashmir". */
const knownState = (name: string) => {
    const key = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
    return INDIAN_STATES.find((s) => key(s) === key(name)) || '';
};

/** The step hints, spoken to the person signing themselves up. */
const SELF_HINTS = ['Who you are and how you sign in', 'Your identity documents and shop address', 'Optional extras', 'Check everything, then create'];

type PreviewRow = { label: string; value: string; ok: boolean; note?: string };
const BAR_W = [96, 132, 88, 112, 72, 120];

/**
 * The public signup's side panel: the application as the admin will see it,
 * filling in as the retailer types. Empty fields are the product's gray lines;
 * each ticks when its step's checks pass. Ends on the fee and what happens next.
 */
const ApplicationPreview = ({ rows }: { rows: PreviewRow[] }) => {
    const ready = rows.filter((r) => r.ok).length;
    return (
        <aside className="lg:sticky lg:top-6 lg:self-start">
            <div className="hd-window overflow-hidden rounded-2xl bg-[var(--hd-surface)]">
                <div className="flex items-baseline justify-between gap-4 border-b border-[var(--hd-line)] px-5 py-4">
                    <p className="text-[15px] font-medium text-[var(--hd-ink)]">Your application</p>
                    <p className="lp-figure text-[13px] text-[var(--hd-ink-3)]"><Roll value={String(ready)} /> of {rows.length} ready</p>
                </div>
                <dl className="px-2 py-1.5">
                    {rows.map((r, i) => (
                        <div key={r.label} className="flex h-12 items-center gap-3 px-3 text-[14px]">
                            <dt className="w-[68px] flex-none text-[var(--hd-ink-3)]">{r.label}</dt>
                            <dd className="min-w-0 flex-1 truncate text-[var(--hd-ink)]">
                                {r.value ? (
                                    <span className={r.label === 'Aadhaar' || r.label === 'PAN' || r.label === 'Mobile' ? 'lp-figure' : ''}>{r.value}</span>
                                ) : (
                                    <span aria-label="Not filled yet" className="block h-[6px] rounded-full bg-[var(--hd-bar)]" style={{ width: BAR_W[i % BAR_W.length] }} />
                                )}
                            </dd>
                            <Slot
                                className="flex-none justify-items-end"
                                at={r.ok ? 1 : 0}
                                states={[
                                    [0, <span className="text-[12px] text-[var(--hd-ink-3)]">{r.value ? r.note ?? '' : ''}</span>],
                                    [1, <span className="flex size-[18px] items-center justify-center rounded-full bg-[var(--lp-positive)]" aria-label="Ready"><Check className="size-3 text-[var(--hd-surface)]" strokeWidth={3} /></span>],
                                ]}
                            />
                        </div>
                    ))}
                </dl>
                <div className="border-t border-[var(--hd-line)] px-5 py-4">
                    <div className="flex items-baseline justify-between gap-4 text-[14px]">
                        <span className="text-[var(--hd-ink)]">Onboarding charge</span>
                        <span className="lp-figure text-[var(--hd-ink)]">₹99</span>
                    </div>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--hd-ink-2)]">
                        Paid by UPI right after you create the account. An admin then approves it, and you finish AEPS onboarding from the AEPS page.
                    </p>
                </div>
            </div>
        </aside>
    );
};

const CreateRetailerWizard = ({
    formData, setFormData, parentName, merchantCode,
    aadhaarPicture, setAadhaarPicture, panPicture, setPanPicture, profilePicture, setProfilePicture,
    otpSent, sendingOtp, isEmailVerified, verifyingEmail, onSendOtp, onVerifyEmail, onResetEmail,
    mobileOtpSent = false, sendingMobileOtp = false, isMobileVerified = false, verifyingMobile = false,
    onSendMobileOtp, onVerifyMobile, onResetMobile,
    isLoading, message, onSubmit, kind = 'retailer', self = false,
}: {
    formData: RetailerForm;
    setFormData: (f: RetailerForm) => void;
    parentName: string;
    merchantCode: string;
    aadhaarPicture: File | null; setAadhaarPicture: (f: File | null) => void;
    panPicture: File | null; setPanPicture: (f: File | null) => void;
    profilePicture: File | null; setProfilePicture: (f: File | null) => void;
    // Email OTP is only asked of distributors; a retailer may be onboarded remotely
    // and cannot be expected to read out a code, so retailers skip it.
    otpSent?: boolean; sendingOtp?: boolean; isEmailVerified?: boolean; verifyingEmail?: boolean;
    onSendOtp?: () => void; onVerifyEmail?: () => void; onResetEmail?: () => void;
    mobileOtpSent?: boolean; sendingMobileOtp?: boolean; isMobileVerified?: boolean; verifyingMobile?: boolean;
    onSendMobileOtp?: () => void; onVerifyMobile?: () => void; onResetMobile?: () => void;
    isLoading: boolean;
    message: string;
    onSubmit: (e: React.FormEvent) => void;
    /** Admins onboard distributors with the same flow, minus the retailer-only parts. */
    kind?: 'retailer' | 'distributor';
    /** A retailer signing themselves up from the public site: verifies their email, has no packages or parent. */
    self?: boolean;
}) => {
    const isRetailer = kind === 'retailer';
    // A self signup gets every service; the admin who approves it can switch them off.
    const showPackages = isRetailer && !self;
    const STEPS = showPackages ? RETAILER_STEPS : DISTRIBUTOR_STEPS;
    const noun = isRetailer ? 'retailer' : 'distributor';
    const needsEmailOtp = !isRetailer;
    const needsMobileOtp = self;
    // On the public signup page the labels read in sentence case, like the rest of the site.
    // The public signup and the admin/distributor portals share the public site's controls;
    // the retailer portal never shows this wizard, but anything else keeps the portal set.
    const { user } = useAuth();
    const pub = self || user?.role === 'admin' || user?.role === 'distributor';
    const LBL = pub ? 'text-sm text-muted-foreground' : LABEL;
    const C = pub ? PUBLIC : PORTAL;
    const [step, setStep] = useState(0);
    const [touched, setTouched] = useState<Set<number>>(new Set());
    const [showPassword, setShowPassword] = useState(false);

    // The QR read is slow; the form may change meanwhile, so the fill merges into the latest one.
    const latestForm = useRef(formData);
    latestForm.current = formData;
    const [aadhaarBack, setAadhaarBack] = useState<File | null>(null);
    const [qrState, setQrState] = useState<{ reading?: boolean; ok?: string; error?: string }>({});

    /** Reads the QR on the back of the Aadhaar and fills the address from it. */
    const readAadhaarBack = async (file: File | null) => {
        setAadhaarBack(file);
        setQrState({});
        if (!file) return;
        setQrState({ reading: true });
        try {
            const body = new FormData();
            body.append('image', file);
            const res = await fetch(`${import.meta.env.VITE_BACKEND_URL}/api/auth/aadhaar-address`, { method: 'POST', body });
            const json = await res.json().catch(() => ({}));
            // A failed read never blocks signup: the address is typed in by hand instead.
            if (!json.success) return setQrState({ error: 'Could not read the QR. No problem: type the shop address below.' });
            const a = json.data || {};
            const filled = Object.fromEntries(
                Object.entries({ businessAddress: a.businessAddress, city: a.city, district: a.district, state: knownState(a.state || ''), landmark: a.landmark })
                    .filter(([, val]) => val),
            );
            setFormData({ ...latestForm.current, ...filled });
            setQrState({ ok: 'Address filled from the Aadhaar QR. Check it before continuing.' });
        } catch {
            setQrState({ error: 'Could not read the QR. No problem: type the shop address below.' });
        }
    };

    const v = (k: string) => String(formData[k] ?? '');
    const set = (k: string, value: string | boolean) => setFormData({ ...formData, [k]: value });

    // Errors for every step, shown only once the user has tried to leave that step.
    const errors: Record<string, string>[] = [
        {
            ...(!v('firstName').trim() && { firstName: 'Required' }),
            ...(!v('lastName').trim() && { lastName: 'Required' }),
            ...(!/^\S+@\S+\.\S+$/.test(v('email')) ? { email: 'Enter a valid email' } : needsEmailOtp && !isEmailVerified ? { email: 'Verify this email with the OTP' } : {}),
            ...(!MOBILE.test(v('contactNumber')) ? { contactNumber: 'Enter a 10-digit mobile number' } : needsMobileOtp && !isMobileVerified ? { contactNumber: 'Verify this mobile number with WhatsApp OTP' } : {}),
            ...(!v('dob') && { dob: 'Required' }),
            ...(v('password').length < 6 && { password: 'At least 6 characters' }),
        },
        {
            ...(!v('businessName').trim() && { businessName: 'Required' }),
            ...(!AADHAAR.test(v('aadhaarNumber')) && { aadhaarNumber: 'Aadhaar is 12 digits' }),
            ...(!PAN.test(v('panNumber')) && { panNumber: 'Format: ABCDE1234F' }),
            ...(isRetailer && !aadhaarPicture && { aadhaarPicture: 'Upload the Aadhaar photo' }),
            ...(isRetailer && !panPicture && { panPicture: 'Upload the PAN photo' }),
            ...(!v('businessAddress').trim() && { businessAddress: 'Required' }),
            ...(!v('city').trim() && { city: 'Required' }),
            ...(!v('district').trim() && { district: 'Required' }),
            ...(!v('state') && { state: 'Select a state' }),
        },
        {},
        {},
    ];
    const err = (k: string) => (touched.has(step) ? errors[step][k] : undefined);
    const stepValid = (i: number) => Object.keys(errors[i]).length === 0;
    const firstInvalid = errors.findIndex((e) => Object.keys(e).length > 0);

    const next = () => {
        setTouched(new Set(touched).add(step));
        if (stepValid(step)) setStep(step + 1);
    };
    const jump = (i: number) => {
        // Forward jumps only past steps that are already complete.
        if (i <= step || errors.slice(0, i).every((e) => Object.keys(e).length === 0)) setStep(i);
        else setTouched(new Set(touched).add(step));
    };

    const inputCls = (k: string) => `${C.input} ${err(k) ? 'border-red-500/60 focus:border-red-500 focus:ring-red-500/15' : ''}`;
    const text = (k: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, clean?: (s: string) => string) => (
        <input
            name={k}
            value={v(k)}
            onChange={(e) => set(k, clean ? clean(e.target.value) : e.target.value)}
            className={inputCls(k)}
            {...props}
        />
    );

    const done = message.toLowerCase().includes('success');

    return (
        <div className="flex flex-col gap-6 w-full animate-in fade-in slide-in-from-bottom-2 duration-200">
            {/* Hero + stepper */}
            <section className={pub ? '' : 'relative overflow-hidden top-glow rounded-3xl border bg-card p-6 md:p-8 shadow-sm'}>
                <div className="relative flex flex-col gap-8">
                    {/* The signup page sets its own title; the portals get their page header. */}
                    {!self && (
                        <PageHeader
                            eyebrow={isRetailer ? 'Add new' : 'Admin'}
                            title={`Onboard a ${noun}`}
                            description={isRetailer ? `Four short steps. They'll join your network under ${parentName}.` : 'Four short steps to add a distributor to the platform.'}
                        />
                    )}

                    {pub ? (
                        <ol className="flex items-center gap-3">
                            {STEPS.map((s, i) => {
                                const state = i < step ? 'done' : i === step ? 'current' : 'todo';
                                return (
                                    <li key={s.title} className={`flex items-center gap-3 ${i < STEPS.length - 1 ? 'flex-1' : ''}`}>
                                        <button type="button" onClick={() => jump(i)} aria-current={state === 'current' ? 'step' : undefined} className="flex flex-none items-center gap-2.5 rounded-lg py-1 text-left">
                                            <span
                                                className={`flex size-7 flex-none items-center justify-center rounded-full text-[13px] transition-colors duration-200 ${
                                                    state === 'current' ? 'bg-[var(--lp-accent)] text-white' : state === 'done' ? 'bg-[var(--lp-fg)] text-[var(--lp-bg)]' : 'border border-[var(--lp-border-strong)] text-[var(--lp-muted)]'
                                                }`}
                                            >
                                                {state === 'done' ? <Check size={14} strokeWidth={2.5} /> : i + 1}
                                            </span>
                                            <span className={`hidden text-[15px] sm:inline ${state === 'todo' ? 'text-[var(--lp-muted)]' : 'text-[var(--lp-fg)]'}`}>{s.title}</span>
                                        </button>
                                        {i < STEPS.length - 1 && <span aria-hidden className={`h-px flex-1 transition-colors duration-300 ${i < step ? 'bg-[var(--lp-fg)]' : 'bg-[var(--lp-border-strong)]'}`} />}
                                    </li>
                                );
                            })}
                        </ol>
                    ) : (
                    <ol className="grid grid-cols-4 gap-2">
                        {STEPS.map((s, i) => {
                            const state = i < step ? 'done' : i === step ? 'current' : 'todo';
                            return (
                                <li key={s.title}>
                                    <button type="button" onClick={() => jump(i)} className="group w-full text-left">
                                        <div className={`h-1.5 rounded-full transition-colors ${state === 'todo' ? 'bg-black/10 dark:bg-white/10' : 'bg-zinc-800 dark:bg-zinc-200'}`} />
                                        <div className="mt-3 flex items-center gap-2">
                                            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ring-1 ${state === 'current' ? 'bg-primary text-white ring-primary' : state === 'done' ? SILVER_TILE : 'bg-background text-muted-foreground ring-border'}`}>
                                                {state === 'done' ? <Check size={14} /> : i + 1}
                                            </span>
                                            <div className="hidden min-w-0 sm:block">
                                                <p className={`truncate text-sm font-semibold ${state === 'todo' ? 'text-muted-foreground' : ''}`}>{s.title}</p>
                                                <p className="truncate text-[11px] text-muted-foreground">{s.hint}</p>
                                            </div>
                                        </div>
                                    </button>
                                </li>
                            );
                        })}
                    </ol>
                    )}
                </div>
            </section>

            <form
                onSubmit={(e) => {
                    // Enter in a field moves forward instead of submitting half a form.
                    if (step < STEPS.length - 1) { e.preventDefault(); next(); return; }
                    if (firstInvalid !== -1) { e.preventDefault(); setStep(firstInvalid); setTouched(new Set(touched).add(firstInvalid)); return; }
                    onSubmit(e);
                }}
                className="grid gap-6 lg:grid-cols-3"
            >
                <section className={`${C.card} lg:col-span-2`}>
                    {pub ? (
                        <div className="mb-7">
                            <p className="text-sm text-[var(--lp-muted)]">Step {step + 1} of {STEPS.length}</p>
                            <h2 className="mt-1 text-2xl font-medium tracking-[-0.01em] text-[var(--lp-fg)]">{STEPS[step].title}</h2>
                            <p className="mt-1 text-[15px] text-[var(--lp-fg-2)]">{self ? SELF_HINTS[step] : STEPS[step].hint}</p>
                        </div>
                    ) : (
                    <div className="mb-6 flex items-center gap-3">
                        {(() => { const Icon = STEPS[step].icon; return <div className={`rounded-xl p-2 ${SILVER_TILE}`}><Icon className="h-4 w-4" /></div>; })()}
                        <div>
                            <p className={LBL}>Step {step + 1} of {STEPS.length}</p>
                            <h2 className="text-lg font-semibold">{STEPS[step].title}</h2>
                        </div>
                    </div>
                    )}

                    {step === 0 && (
                        <div className="grid gap-5 md:grid-cols-2 animate-in fade-in duration-300">
                            <Field label="Name" required error={err('firstName') || err('lastName')} className="md:col-span-2">
                                <div className="grid grid-cols-[90px_1fr_1fr] gap-2">
                                    <select value={v('prefix')} onChange={(e) => set('prefix', e.target.value)} className={C.input} aria-label="Prefix">
                                        {['Mr', 'Mrs', 'Miss'].map((p) => <option key={p}>{p}</option>)}
                                    </select>
                                    {text('firstName', { placeholder: 'First name', autoComplete: 'off' })}
                                    {text('lastName', { placeholder: 'Last name', autoComplete: 'off' })}
                                </div>
                            </Field>

                            <Field label="Email" required error={err('email')} hint={!needsEmailOtp || isEmailVerified ? undefined : 'We send a 6-digit code to confirm the address.'} className="md:col-span-2">
                                <div className="flex gap-2">
                                    <div className="relative flex-1">
                                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                        {text('email', { type: 'email', placeholder: 'name@example.com', disabled: needsEmailOtp && otpSent, className: `${inputCls('email')} pl-9 disabled:opacity-70` })}
                                        {needsEmailOtp && isEmailVerified && <CheckCircle2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-500" />}
                                    </div>
                                    {!needsEmailOtp ? null : !otpSent ? (
                                        <button type="button" onClick={onSendOtp} disabled={sendingOtp || !/^\S+@\S+\.\S+$/.test(v('email'))} className={C.secondary}>
                                            {sendingOtp ? <Loader2 size={16} className="animate-spin" /> : null} Send OTP
                                        </button>
                                    ) : !isEmailVerified ? (
                                        <button type="button" onClick={onResetEmail} className={C.secondary}>Change</button>
                                    ) : null}
                                </div>
                                {needsEmailOtp && otpSent && !isEmailVerified && (
                                    <div className="mt-2 flex gap-2 animate-in fade-in">
                                        <input
                                            value={v('otp')}
                                            onChange={(e) => set('otp', e.target.value.replace(/\D/g, '').slice(0, 6))}
                                            placeholder="6-digit OTP"
                                            inputMode="numeric"
                                            className={`${C.input} font-mono tracking-[0.4em]`}
                                        />
                                        <button type="button" onClick={onVerifyEmail} disabled={verifyingEmail || v('otp').length !== 6} className={C.primary}>
                                            {verifyingEmail ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />} Verify
                                        </button>
                                    </div>
                                )}
                            </Field>

                            <Field label="Mobile" required error={err('contactNumber')} hint={needsMobileOtp && !isMobileVerified ? 'We send a verification code to this number on WhatsApp.' : undefined}>
                                <div className="flex gap-2">
                                    <div className="relative flex flex-1">
                                        <span className={C.prefix}>+91</span>
                                        {text('contactNumber', { inputMode: 'numeric', placeholder: '98765 43210', disabled: needsMobileOtp && mobileOtpSent, className: `${inputCls('contactNumber')} rounded-l-none disabled:opacity-70` }, (s) => s.replace(/\D/g, '').slice(0, 10))}
                                        {needsMobileOtp && isMobileVerified && <CheckCircle2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-500" />}
                                    </div>
                                    {!needsMobileOtp ? null : !mobileOtpSent ? (
                                        <button type="button" onClick={onSendMobileOtp} disabled={sendingMobileOtp || !MOBILE.test(v('contactNumber'))} className={C.secondary}>
                                            {sendingMobileOtp ? <Loader2 size={16} className="animate-spin" /> : null} Send WhatsApp OTP
                                        </button>
                                    ) : !isMobileVerified ? (
                                        <button type="button" onClick={onResetMobile} className={C.secondary}>Change</button>
                                    ) : null}
                                </div>
                                {needsMobileOtp && mobileOtpSent && !isMobileVerified && (
                                    <div className="mt-2 flex gap-2 animate-in fade-in">
                                        <input
                                            value={v('otp')}
                                            onChange={(e) => set('otp', e.target.value.replace(/\D/g, '').slice(0, 8))}
                                            placeholder="OTP code"
                                            inputMode="numeric"
                                            className={`${C.input} font-mono tracking-[0.4em]`}
                                        />
                                        <button type="button" onClick={onVerifyMobile} disabled={verifyingMobile || v('otp').length < 6} className={C.primary}>
                                            {verifyingMobile ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />} Verify
                                        </button>
                                    </div>
                                )}
                            </Field>
                            <Field label="Date of birth" required error={err('dob')}>
                                {text('dob', { type: 'date', max: new Date().toISOString().slice(0, 10), className: `${inputCls('dob')} dark:[color-scheme:dark]` })}
                            </Field>

                            <Field label="Password" required error={err('password')} hint={self ? 'You can change it after signing in.' : 'They can change it after signing in.'}>
                                <div className="relative">
                                    {text('password', { type: showPassword ? 'text' : 'password', placeholder: 'At least 6 characters', autoComplete: 'new-password', className: `${inputCls('password')} pr-16` })}
                                    <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
                                        {showPassword ? 'Hide' : 'Show'}
                                    </button>
                                </div>
                            </Field>
                            <FilePicker compact={pub} label="Profile photo" file={profilePicture} onChange={setProfilePicture} />

                            {!isRetailer && (
                                <Field label="Distributor ID (auto-generated)">
                                    <input value={merchantCode} disabled className={`${C.input} font-mono disabled:cursor-not-allowed disabled:opacity-70`} />
                                </Field>
                            )}
                            {isRetailer && !self && (
                            <div className="md:col-span-2 rounded-2xl border bg-background p-4">
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <Field label="Retailer ID (auto-generated)">
                                        <input value={merchantCode} disabled className={`${C.input} font-mono disabled:cursor-not-allowed disabled:opacity-70`} />
                                    </Field>
                                    <Field label="Parent distributor">
                                        <input value={parentName} disabled className={`${C.input} disabled:cursor-not-allowed disabled:opacity-70`} />
                                    </Field>
                                </div>
                            </div>
                            )}
                        </div>
                    )}

                    {step === 1 && (
                        <div className="grid gap-5 md:grid-cols-2 animate-in fade-in duration-300">
                            <Field label="Aadhaar number" required error={err('aadhaarNumber')}>
                                {text('aadhaarNumber', { inputMode: 'numeric', placeholder: '1234 5678 9012', className: `${inputCls('aadhaarNumber')} font-mono tracking-wider` }, (s) => s.replace(/\D/g, '').slice(0, 12))}
                            </Field>
                            <Field label="PAN number" required error={err('panNumber')}>
                                {text('panNumber', { placeholder: 'ABCDE1234F', className: `${inputCls('panNumber')} font-mono uppercase tracking-wider` }, (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))}
                            </Field>
                            <FilePicker compact={pub} label="Aadhaar photo" required={isRetailer} file={aadhaarPicture} onChange={setAadhaarPicture} error={err('aadhaarPicture')} />
                            <FilePicker compact={pub} label="PAN photo" required={isRetailer} file={panPicture} onChange={setPanPicture} error={err('panPicture')} />
                            <div className="space-y-1.5">
                                <FilePicker compact={pub} label="Aadhaar back photo (optional)" file={aadhaarBack} onChange={readAadhaarBack} />
                                {/* Blocks the form while the QR is read: anything typed meanwhile would be overwritten by the fill. */}
                                {qrState.reading && (
                                    <div role="alertdialog" aria-modal="true" aria-live="polite" aria-label="Reading your Aadhaar QR" className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
                                        <div className="flex w-full max-w-xs flex-col items-center gap-3 rounded-2xl bg-card p-6 text-center shadow-2xl">
                                            <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                            <p className="font-semibold">Reading your Aadhaar QR</p>
                                            <p className="text-sm text-muted-foreground">The shop address is being filled in. Please wait.</p>
                                        </div>
                                    </div>
                                )}
                                <p className={`text-xs ${qrState.error ? 'text-amber-600 dark:text-amber-400' : qrState.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
                                    {qrState.reading ? <span className="inline-flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> Reading the QR…</span>
                                        : qrState.error || qrState.ok || 'Optional. Upload the side with the QR to fill the address, or type it below.'}
                                </p>
                            </div>

                            <div className="md:col-span-2 border-t pt-5">
                                <p className={`${LBL} mb-4 flex items-center gap-2`}><Building2 size={14} /> Shop details</p>
                                <div className="grid gap-5 md:grid-cols-2">
                                    <Field label="Business name" required error={err('businessName')}>
                                        {text('businessName', { placeholder: 'e.g. Sharma Mobile Centre' })}
                                    </Field>
                                    <Field label="Company registered name">
                                        {text('companyRegisterName', { placeholder: 'Optional' })}
                                    </Field>
                                    <Field label="Street address" required error={err('businessAddress')} className="md:col-span-2">
                                        {text('businessAddress', { placeholder: 'Shop no., street, area' })}
                                    </Field>
                                    <Field label="City" required error={err('city')}>{text('city', { placeholder: 'City' })}</Field>
                                    <Field label="District" required error={err('district')}>{text('district', { placeholder: 'District' })}</Field>
                                    <Field label="State" required error={err('state')}>
                                        <select value={v('state')} onChange={(e) => set('state', e.target.value)} className={inputCls('state')}>
                                            <option value="" disabled>Select state</option>
                                            {INDIAN_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
                                        </select>
                                    </Field>
                                    <Field label="Landmark">{text('landmark', { placeholder: 'Optional' })}</Field>
                                </div>
                            </div>
                        </div>
                    )}

                    {step === 2 && (
                        <div className="space-y-6 animate-in fade-in duration-300">
                            <div>
                                <p className={`${LBL} mb-4 flex items-center gap-2`}><Globe size={14} /> Branding & support <span className="normal-case tracking-normal">(optional)</span></p>
                                <div className="grid gap-5 md:grid-cols-2">
                                    <Field label="Brand name">{text('brandName', { placeholder: 'Brand name' })}</Field>
                                    <Field label="Website">
                                        <div className="flex">
                                            <span className={C.prefix}>https://</span>
                                            {text('website', { placeholder: 'www.company.com', className: `${C.input} rounded-l-none` })}
                                        </div>
                                    </Field>
                                    <Field label="Support email">{text('supportEmail', { type: 'email', placeholder: 'support@company.com' })}</Field>
                                    <Field label="Support mobile">{text('supportMobile', { inputMode: 'numeric', placeholder: 'Support number' }, (s) => s.replace(/\D/g, '').slice(0, 10))}</Field>
                                </div>
                            </div>

                            {showPackages && (
                            <div className="border-t pt-5">
                                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                                    <p className={`${LBL} flex items-center gap-2`}><Package size={14} /> Service packages</p>
                                    <p className="w-full text-xs text-muted-foreground">Services set to No are hidden from the retailer and blocked. You can change this later from the retailer's page.</p>
                                    <div className="flex gap-2">
                                        {(['Yes', 'No'] as const).map((p) => (
                                            <button
                                                key={p}
                                                type="button"
                                                onClick={() => setFormData({ ...formData, ...Object.fromEntries(PACKAGES.map(([k]) => [k, p])) })}
                                                className="rounded-lg border bg-background px-2.5 py-1 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10"
                                            >
                                                All {p}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className="divide-y rounded-2xl border bg-background">
                                    {PACKAGES.map(([key, label, hint]) => (
                                        <div key={key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                                            <div>
                                                <p className="text-sm font-medium">{label}</p>
                                                <p className="text-xs text-muted-foreground">{hint}</p>
                                            </div>
                                            <div className="inline-flex rounded-xl border bg-card p-1" role="radiogroup" aria-label={`${label} package`}>
                                                {PACKAGE_OPTIONS.map(([value, text]) => (
                                                    <button
                                                        key={value}
                                                        type="button"
                                                        role="radio"
                                                        aria-checked={v(key) === value}
                                                        onClick={() => set(key, value)}
                                                        className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${v(key) === value ? 'btn-primary' : 'text-muted-foreground hover:text-foreground'}`}
                                                    >
                                                        {text}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            )}
                        </div>
                    )}

                    {step === 3 && (
                        <div className="space-y-4 animate-in fade-in duration-300">
                            {[
                                { title: 'Account', to: 0, rows: [
                                    ['Name', `${v('prefix')} ${v('firstName')} ${v('lastName')}`],
                                    ['Email', v('email')], ['Mobile', v('contactNumber') && `+91 ${v('contactNumber')}`],
                                    ['Date of birth', v('dob')], ...(self ? [] : [[isRetailer ? 'Retailer ID' : 'Distributor ID', merchantCode]]),
                                ] },
                                { title: 'KYC & business', to: 1, rows: [
                                    ['Aadhaar', v('aadhaarNumber') && `XXXX XXXX ${v('aadhaarNumber').slice(-4)}`], ['PAN', v('panNumber')],
                                    ['Documents', [aadhaarPicture && 'Aadhaar', panPicture && 'PAN', profilePicture && 'Profile'].filter(Boolean).join(', ')],
                                    ['Business', v('businessName')],
                                    ['Address', [v('businessAddress'), v('city'), v('district'), v('state')].filter(Boolean).join(', ')],
                                ] },
                                { title: STEPS[2].title, to: 2, rows: [
                                    ['Brand', v('brandName')], ['Website', v('website')],
                                    ...(showPackages ? [['Packages', PACKAGES.every(([k]) => v(k) === 'Yes') ? 'All services' : PACKAGES.filter(([k]) => v(k) === 'Yes').map(([, l]) => l).join(', ') || 'None']] : []),
                                ] },
                            ].map((block) => (
                                <div key={block.title} className="rounded-2xl border bg-background p-4">
                                    <div className="mb-3 flex items-center justify-between">
                                        <p className="text-sm font-semibold">{block.title}</p>
                                        <button type="button" onClick={() => setStep(block.to)} className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
                                            <Pencil size={12} /> Edit
                                        </button>
                                    </div>
                                    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                                        {block.rows.map(([k, val]) => (
                                            <div key={k} className="flex justify-between gap-3 text-sm sm:block">
                                                <dt className={`${pub ? 'text-xs' : 'text-[11px] uppercase tracking-wider'} text-muted-foreground`}>{k}</dt>
                                                <dd className="truncate font-medium">{val || <span className="text-muted-foreground">—</span>}</dd>
                                            </div>
                                        ))}
                                    </dl>
                                </div>
                            ))}
                            {message && (
                                <div className={`rounded-xl border px-4 py-3 text-sm ${done ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : isLoading ? 'bg-background text-muted-foreground' : 'border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-400'}`}>
                                    {message}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="mt-8 flex items-center justify-between gap-3 border-t pt-5">
                        <button type="button" onClick={() => setStep(step - 1)} disabled={step === 0 || isLoading} className={`${C.secondary} disabled:invisible`}>
                            <ArrowLeft size={16} /> Back
                        </button>
                        {step < STEPS.length - 1 ? (
                            <button type="submit" className={C.primary}>
                                {step === 2 ? 'Review' : 'Continue'} <ArrowRight size={16} />
                            </button>
                        ) : (
                            <button type="submit" disabled={isLoading || done} className={`${C.primary} px-6`}>
                                {isLoading ? <Loader2 size={16} className="animate-spin" /> : done ? <CheckCircle2 size={16} /> : <UserPlus size={16} />}
                                {isLoading ? 'Creating…' : done ? 'Created' : self ? 'Create account' : `Create ${noun}`}
                            </button>
                        )}
                    </div>
                </section>

                {self ? (
                    <ApplicationPreview
                        rows={[
                            { label: 'Name', value: [v('firstName'), v('lastName')].filter((x) => x.trim()).join(' '), ok: !!(v('firstName').trim() && v('lastName').trim()) },
                            { label: 'Email', value: v('email'), ok: /^\S+@\S+\.\S+$/.test(v('email')) },
                            { label: 'Mobile', value: v('contactNumber') && `+91 ${v('contactNumber')}`, ok: MOBILE.test(v('contactNumber')) && !!v('dob') && isMobileVerified },
                            { label: 'Aadhaar', value: v('aadhaarNumber') && `XXXX XXXX ${v('aadhaarNumber').slice(-4).padStart(4, '•')}`, ok: AADHAAR.test(v('aadhaarNumber')) && !!aadhaarPicture },
                            { label: 'PAN', value: v('panNumber'), ok: PAN.test(v('panNumber')) && !!panPicture },
                            { label: 'Shop', value: [v('businessName'), v('city')].filter((x) => x.trim()).join(', '), ok: !!(v('businessName') && v('businessAddress') && v('city') && v('district') && v('state')) },
                        ]}
                    />
                ) : (
                <aside className="flex flex-col gap-6">
                    <section className={CARD}>
                        <p className={`${LBL} mb-4`}>Checklist</p>
                        <ul className="space-y-3 text-sm">
                            {[
                                needsEmailOtp ? ['Email verified', isEmailVerified] : ['Valid email', /^\S+@\S+\.\S+$/.test(v('email'))],
                                [needsMobileOtp ? 'WhatsApp mobile verified & date of birth' : 'Mobile & date of birth', MOBILE.test(v('contactNumber')) && !!v('dob') && (!needsMobileOtp || isMobileVerified)],
                                [isRetailer ? 'Aadhaar number & photo' : 'Aadhaar number', AADHAAR.test(v('aadhaarNumber')) && (!isRetailer || !!aadhaarPicture)],
                                [isRetailer ? 'PAN number & photo' : 'PAN number', PAN.test(v('panNumber')) && (!isRetailer || !!panPicture)],
                                ['Shop address', !!(v('businessName') && v('businessAddress') && v('city') && v('district') && v('state'))],
                            ].map(([label, ok]) => (
                                <li key={label as string} className="flex items-center gap-3">
                                    <span className={`flex h-5 w-5 items-center justify-center rounded-full ${ok ? 'bg-emerald-500 text-white' : 'border bg-background'}`}>
                                        {ok && <Check size={12} />}
                                    </span>
                                    <span className={ok ? '' : 'text-muted-foreground'}>{label}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                    <section className={CARD}>
                        <div className="flex items-start gap-3">
                            <div className={`rounded-xl p-2 ${SILVER_TILE}`}><ShieldCheck className="h-4 w-4" /></div>
                            <div className="text-sm">
                                <p className="font-semibold">{self ? 'After you sign up' : 'After you create them'}</p>
                                <p className="mt-1 text-muted-foreground">{self ? <>An admin checks your details. Sign in with this email and password to see the status; once approved, finish AEPS onboarding from the AEPS page.</> : isRetailer ? <>They sign in with this email and password, then complete AEPS onboarding themselves from the AEPS page.</> : <>They sign in with this email and password and can start onboarding retailers right away. Find them under <b>Users</b>.</>}</p>
                            </div>
                        </div>
                    </section>
                </aside>
                )}
            </form>
        </div>
    );
};

export default CreateRetailerWizard;
