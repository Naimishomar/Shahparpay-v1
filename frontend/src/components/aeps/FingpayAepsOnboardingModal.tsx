import { useEffect, useState } from 'react';
import axios from 'axios';
import { Check, CheckCircle2, Fingerprint, Landmark, Loader2, UploadCloud, X } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { captureBiometric, type DeviceBrand } from '../../utils/rdService';

type Props = {
  open: boolean;
  status: any;
  authServiceType?: 'AEPS' | 'AP';
  location?: { latitude?: number; longitude?: number } | null;
  onClose: () => void;
  onChanged: () => void;
};

const api = `${import.meta.env.VITE_BACKEND_URL}/api/aeps/fingpay`;
const tokenConfig = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });

export default function FingpayAepsOnboardingModal({ open, status, authServiceType = 'AEPS', location, onClose, onChanged }: Props) {
  const [step, setStep] = useState(status?.step || 'register');
  const [busy, setBusy] = useState(false);
  const [device, setDevice] = useState<DeviceBrand>('mantra');
  const [serial, setSerial] = useState(status?.deviceIMEI || '');
  const [pid, setPid] = useState('');
  const [scanStatus, setScanStatus] = useState<'closed' | 'scanning' | 'captured'>('closed');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(Boolean(status?.ekycOtpSent));
  const [types, setTypes] = useState<{ code: string; label: string }[]>([]);
  const [form, setForm] = useState({ merchantLoginId: status?.merchantLoginId || '', merchantLoginPin: '', shopAddress: '', city: '', district: '', state: '', stateCode: '', pincode: '', bankName: '', bankIIN: status?.bankIIN || '', accountNumber: '', ifsc: '', branch: '', accountName: '', companyType: '' });
  const [aadhaarPayBanks, setAadhaarPayBanks] = useState<{ iinno: string; bankName: string }[]>([]);
  const [aadhaarPayBankIIN, setAadhaarPayBankIIN] = useState('');
  const [error, setError] = useState('');
  const [providerDiagnostic, setProviderDiagnostic] = useState<{ httpStatus?: number; error?: string; path?: string; timestamp?: number | string } | null>(null);
  const [errorNextStep, setErrorNextStep] = useState<'register' | 'ekyc' | 'twofa' | null>(null);
  const [banks, setBanks] = useState<{ iinno: string; bankName: string }[]>([]);
  const [states, setStates] = useState<{ code: string; label: string }[]>([]);
  const [images, setImages] = useState<{ merchantPanImage: File | null; maskedAadharImage: File | null; backgroundImageOfShop: File | null }>({ merchantPanImage: null, maskedAadharImage: null, backgroundImageOfShop: null });
  const [kycMessage, setKycMessage] = useState('');

  useEffect(() => {
    if (!open) return;
    setStep(status?.step || 'register');
    setSerial((value: string) => value || status?.deviceIMEI || '');
    setOtpSent(Boolean(status?.ekycOtpSent));
    if (status?.merchantLoginId) {
      setForm((value) => ({ ...value, merchantLoginId: status.merchantLoginId }));
    }
    axios.get(`${api}/company-types`, tokenConfig()).then((response) => {
      if (response.data?.success && Array.isArray(response.data.data)) setTypes(response.data.data);
    }).catch(() => setError('Could not load Fingpay company types. Close and reopen this window to retry.'));
    axios.get(`${api}/banks`, tokenConfig()).then((response) => {
      if (response.data?.success && Array.isArray(response.data.data)) setBanks(response.data.data);
    }).catch(() => setError('Could not load Fingpay bank/IIN list. Close and reopen this window to retry.'));
    if (authServiceType === 'AP') {
      axios.get(`${api}/aadhaar-pay-banks`, tokenConfig()).then((response) => {
        if (!response.data?.success || !Array.isArray(response.data.data)) throw new Error('Invalid bank list');
        const rows = response.data.data as { iinno: string; bankName: string }[];
        setAadhaarPayBanks(rows);
        setAadhaarPayBankIIN((current) => {
          if (rows.some((row) => row.iinno === current)) return current;
          return rows.some((row) => row.iinno === status?.bankIIN) ? status.bankIIN : '';
        });
      }).catch(() => setError('Could not load Fingpay Aadhaar Pay bank list. Close and reopen this window to retry.'));
    } else {
      setAadhaarPayBanks([]);
      setAadhaarPayBankIIN('');
    }
    axios.get(`${api}/states`, tokenConfig()).then((response) => {
      if (response.data?.success && Array.isArray(response.data.data)) {
        setStates(response.data.data);
        setForm((value) => {
          if (value.stateCode) return value;
          const match = response.data.data.find((row: any) => row.label.toLowerCase() === String(status?.profile?.state || '').toLowerCase());
          return match ? { ...value, state: match.label, stateCode: match.code } : value;
        });
      }
    }).catch(() => setError('Could not load Fingpay state list. Close and reopen this window to retry.'));
  }, [open, status?.step, status?.deviceIMEI, status?.ekycOtpSent, status?.merchantLoginId, status?.bankIIN, authServiceType]);

  if (!open) return null;
  const coords = { latitude: location?.latitude, longitude: location?.longitude };
  const call = async (path: string, data: Record<string, any> = {}) => {
    const response = await axios.post(`${api}/${path}`, data, tokenConfig());
    if (!response.data?.success) throw new Error(response.data?.message || 'Fingpay request failed.');
    return response.data;
  };
  const rememberDevice = async () => {
    await call('device', { deviceIMEI: serial, deviceName: device[0].toUpperCase() + device.slice(1) });
  };
  const run = async (action: () => Promise<any>) => {
    if (busy) return;
    setBusy(true); setError(''); setErrorNextStep(null); setProviderDiagnostic(null);
    try {
      await action();
      await onChanged();
      window.dispatchEvent(new Event('fingpay-onboarding-updated'));
    }
    catch (e: any) {
      setError(e?.response?.data?.message || e?.message || 'Fingpay request failed.');
      setProviderDiagnostic(e?.response?.data?.data?.providerDiagnostic || null);
      const nextStep = e?.response?.data?.data?.step;
      setErrorNextStep(nextStep === 'register' || nextStep === 'ekyc' || nextStep === 'twofa' ? nextStep : null);
      if (nextStep === 'register' || nextStep === 'ekyc' || nextStep === 'twofa') {
        try { await onChanged(); } catch { /* ignore refresh error */ }
      }
    }
    finally { setBusy(false); }
  };
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((value) => ({
    ...value,
    [key]: key === 'ifsc' ? event.target.value.toUpperCase().slice(0, 11)
      : key === 'pincode' ? event.target.value.replace(/\D/g, '').slice(0, 6)
        : key === 'accountNumber' ? event.target.value.replace(/\D/g, '').slice(0, 18)
          : event.target.value,
  }));
  const field = (key: keyof typeof form, label: string, type = 'text', maxLength?: number, className = '') => <label className={`grid min-w-0 content-start gap-2 text-sm font-medium ${className}`}><span className="min-h-5 leading-5">{label}</span><input className="h-11 w-full min-w-0 rounded-xl border border-input bg-background/70 px-3.5 text-sm font-normal transition placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/10" value={form[key]} onChange={set(key)} type={type} inputMode={key === 'accountNumber' || key === 'pincode' ? 'numeric' : undefined} maxLength={maxLength} /></label>;
  const chooseImage = (key: keyof typeof images) => async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Choose an image file.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('Each Fingpay document image must be 5 MB or smaller.'); return; }
    setImages((value) => ({ ...value, [key]: file }));
  };
  const imageField = (key: keyof typeof images, label: string) => <label className="group relative flex min-h-[88px] min-w-0 cursor-pointer items-center gap-3 overflow-hidden rounded-xl border border-dashed border-border bg-muted/20 p-3.5 transition-colors hover:border-primary/50 hover:bg-accent/30 focus-within:ring-2 focus-within:ring-primary/20">
    <input type="file" accept="image/*" onChange={chooseImage(key)} className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0" aria-label={`Upload ${label}`} />
    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-background text-muted-foreground shadow-sm ring-1 ring-border transition duration-200 group-hover:-translate-y-0.5 group-hover:text-primary group-hover:ring-primary/30">
      {images[key] ? <CheckCircle2 className="size-5 text-emerald-500" /> : <UploadCloud className="size-5 transition-transform duration-200 group-hover:-translate-y-0.5" />}
    </span>
    <span className="grid min-w-0 gap-1">
      <span className="truncate text-sm font-semibold">{label}</span>
      <span className="text-xs font-normal text-muted-foreground">{images[key] ? images[key]?.name : 'Choose an image · JPG or PNG · max 5 MB'}</span>
      <span className="text-[11px] font-medium text-primary">{images[key] ? 'Click to replace' : 'Click to upload'}</span>
    </span>
  </label>;
  const registerMerchant = async () => {
    const payload = new FormData();
    const selectedBankName = banks.find((bank) => bank.iinno === form.bankIIN)?.bankName || form.bankName;
    Object.entries({ ...form, bankName: selectedBankName }).forEach(([key, value]) => payload.append(key, value));
    if (coords.latitude !== undefined) payload.append('latitude', String(coords.latitude));
    if (coords.longitude !== undefined) payload.append('longitude', String(coords.longitude));
    for (const key of ['merchantPanImage', 'maskedAadharImage', 'backgroundImageOfShop'] as const) if (images[key]) payload.append(key, images[key] as File);
    const response = await axios.post(`${api}/register`, payload, tokenConfig());
    if (!response.data?.success) throw new Error(response.data?.message || 'Fingpay registration failed.');
    return response.data;
  };
  const scan = async () => {
    if (busy) return;
    setBusy(true);
    setScanStatus('scanning');
    setError('');
    setErrorNextStep(null);
    setProviderDiagnostic(null);
    setPid('');
    try {
      const options = currentStep === 'ekyc_biometric'
        ? { device, wadh: 'E0jzJ/P8UopUHAieZn8CKqS4WPMi5ZSYXgfnlfkWjrc=' }
        : { device };
      setPid((await captureBiometric(options)).pidData);
      setScanStatus('captured');
    }
    catch (e: any) {
      setScanStatus('closed');
      setError(e?.message || 'Fingerprint capture failed.');
    }
    finally { setBusy(false); }
  };
  const authDone = authServiceType === 'AP' ? status?.isAadhaarPayAuthDoneToday : status?.isDailyAuthDoneToday;
  const currentStep = step === 'ready' && !authDone ? 'twofa' : step;
  const dismissError = () => { setError(''); setErrorNextStep(null); setProviderDiagnostic(null); };
  const panBlocked = /pan\s+is\s+blocked|blocked\s+pan/i.test(error);
  const continueToErrorStep = () => {
    if (errorNextStep) setStep(errorNextStep);
    if (errorNextStep === 'ekyc' || errorNextStep === 'register') { setOtpSent(false); setOtp(''); }
    setPid('');
    dismissError();
  };

  return <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-black/55 p-2 sm:p-5">
    <div className="no-scrollbar max-h-[94dvh] w-full min-w-0 max-w-5xl overflow-x-hidden overflow-y-auto rounded-3xl border bg-background p-5 shadow-2xl sm:p-7">
      <div className="sticky top-0 z-10 -mx-5 mb-6 flex items-center justify-between border-b bg-background/95 px-5 pb-4 pt-1 backdrop-blur sm:-mx-7 sm:px-7">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><Landmark size={20} /></span>
          <div className="min-w-0"><h2 className="text-lg font-semibold sm:text-xl">{currentStep === 'register' ? 'Fingpay merchant registration' : currentStep === 'ekyc' ? 'Fingpay eKYC' : currentStep === 'ekyc_biometric' ? 'Complete merchant eKYC' : currentStep === 'twofa' ? `Fingpay ${authServiceType === 'AP' ? 'Aadhaar Pay' : 'daily AEPS'} login` : 'Fingpay AEPS ready'}</h2><p className="mt-0.5 text-sm text-muted-foreground">Fingpay direct AEPS onboarding</p></div>
        </div>
        <button onClick={onClose} className="ml-3 grid size-10 shrink-0 place-items-center rounded-xl border border-transparent text-muted-foreground transition hover:border-border hover:bg-muted hover:text-foreground" aria-label="Close"><X size={19} /></button>
      </div>
      {currentStep === 'register' ? <div className="grid min-w-0 gap-x-5 gap-y-5 md:grid-cols-2">
        <label className="grid min-w-0 content-start gap-2 text-sm font-medium"><span className="min-h-5 leading-5">Merchant login ID</span><input className="h-11 w-full min-w-0 cursor-not-allowed rounded-xl border border-input bg-muted/50 px-3.5 text-sm font-normal text-muted-foreground" value={form.merchantLoginId} readOnly disabled /></label>
        <label className="grid min-w-0 content-start gap-2 text-sm font-medium"><span className="min-h-5 leading-5">Create merchant PIN</span><input className="h-11 w-full min-w-0 rounded-xl border border-input bg-background/70 px-3.5 text-sm font-normal transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/10" value={form.merchantLoginPin} onChange={(e) => setForm((value) => ({ ...value, merchantLoginPin: e.target.value.replace(/\D/g, '').slice(0, 4) }))} type="password" inputMode="numeric" maxLength={4} placeholder="4 digits" /><span className="-mt-1 text-xs font-normal text-muted-foreground">Use a new 4-digit PIN for Fingpay</span></label>
        {field('shopAddress', 'Shop address', 'text', undefined, 'md:col-span-2')}
        {field('city', 'City')}{field('district', 'District')}
        <label className="grid min-w-0 content-start gap-2 text-sm font-medium"><span className="min-h-5 leading-5">State</span><select className="h-11 w-full min-w-0 rounded-xl border border-input bg-background/70 px-3.5 text-sm font-normal transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/10" value={form.stateCode} onChange={(event) => { const row = states.find((item) => item.code === event.target.value); setForm((value) => ({ ...value, state: row?.label || '', stateCode: event.target.value })); }}><option value="">Choose state</option>{states.map((row) => <option key={row.code} value={row.code}>{row.label}</option>)}</select></label>
        {field('pincode', 'Shop PIN code', 'text', 6)}
        <label className="grid min-w-0 content-start gap-2 text-sm font-medium"><span className="min-h-5 leading-5">Settlement bank</span><select className="h-11 w-full min-w-0 rounded-xl border border-input bg-background/70 px-3.5 text-sm font-normal transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/10" value={form.bankIIN} onChange={(event) => { const bank = banks.find((row) => row.iinno === event.target.value); setForm((value) => ({ ...value, bankIIN: event.target.value, bankName: bank?.bankName || '' })); }}><option value="">Choose Aadhaar-linked bank</option>{banks.map((row) => <option key={row.iinno} value={row.iinno}>{row.bankName}</option>)}</select><span className="-mt-1 text-xs font-normal text-muted-foreground">Use the bank linked to the retailer’s Aadhaar</span></label>
        {field('accountNumber', 'Bank account number', 'text', 18)}
        {field('ifsc', 'IFSC code', 'text', 11)}{field('branch', 'Bank branch')}{field('accountName', 'Account holder name')}
        <div className="grid min-w-0 gap-3 md:col-span-2 xl:grid-cols-3">
          {imageField('merchantPanImage', 'Merchant PAN card')}{imageField('maskedAadharImage', 'Masked Aadhaar card')}{imageField('backgroundImageOfShop', 'Shop front photo')}
        </div>
        <label className="grid min-w-0 content-start gap-2 text-sm font-medium md:col-span-2"><span className="min-h-5 leading-5">Business type</span><select className="h-11 w-full min-w-0 rounded-xl border border-input bg-background/70 px-3.5 text-sm font-normal transition focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/10" value={form.companyType} onChange={set('companyType')}><option value="">Choose business type</option>{types.map((row) => <option key={row.code} value={row.code}>{row.label}</option>)}</select></label>
        <button disabled={busy || !types.length || !form.bankIIN || !form.stateCode || !images.merchantPanImage || !images.maskedAadharImage || !images.backgroundImageOfShop} onClick={() => run(registerMerchant)} className="btn-primary mt-1 min-h-12 rounded-xl px-5 py-3 font-semibold shadow-sm transition hover:shadow-md disabled:opacity-50 md:col-span-2">Submit merchant registration</button>
      </div> : currentStep === 'ekyc' ? <div className="grid gap-3">
        <label className="grid gap-1 text-sm"><span>Scanner serial number</span><input className="rounded-lg border bg-background px-3 py-2" value={serial} onChange={(e) => setSerial(e.target.value)} /></label>
        {otpSent && <label className="grid gap-1 text-sm"><span>eKYC OTP</span><input className="rounded-lg border bg-background px-3 py-2" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" /></label>}
        {!otpSent ? <button disabled={busy || !serial} onClick={() => run(async () => { await rememberDevice(); const result = await call('ekyc/send-otp', { ...coords, deviceIMEI: serial }); setOtpSent(Boolean(result.success)); })} className="btn-primary rounded-xl px-4 py-3 font-semibold">Send eKYC OTP</button> : <div className="grid gap-2 sm:grid-cols-2"><button disabled={busy || otp.length < 4} onClick={() => run(() => call('ekyc/verify-otp', { otp }))} className="btn-primary rounded-xl px-4 py-3 font-semibold">Verify OTP</button><button disabled={busy || !serial} onClick={() => run(async () => { await rememberDevice(); const result = await call('ekyc/send-otp', { ...coords, deviceIMEI: serial }); setOtp(''); setOtpSent(Boolean(result.success)); toast.success('Fresh eKYC OTP sent.'); })} className="rounded-xl border px-4 py-3 font-semibold">Resend eKYC OTP</button></div>}
        <button disabled={busy} onClick={() => run(async () => { await call('reset-step', { targetStep: 'register' }); setOtp(''); setOtpSent(false); setPid(''); setStep('register'); })} className="rounded-xl border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Edit registration / bank details</button>
      </div> : currentStep === 'ekyc_biometric' || currentStep === 'twofa' ? <div className="grid gap-3">
        {currentStep === 'ekyc_biometric' && !form.bankIIN && <label className="grid gap-1 text-sm"><span>Retailer Aadhaar linked bank</span><select className="rounded-lg border bg-background px-3 py-2" value={form.bankIIN} onChange={(event) => { const bank = banks.find((row) => row.iinno === event.target.value); setForm((value) => ({ ...value, bankIIN: event.target.value, bankName: bank?.bankName || '' })); }}><option value="">Select bank from Fingpay IIN list</option>{banks.map((row) => <option key={row.iinno} value={row.iinno}>{row.bankName}</option>)}</select></label>}
        {currentStep === 'twofa' && authServiceType === 'AP' && <label className="grid gap-1 text-sm"><span>Retailer Aadhaar linked bank</span><select className="rounded-lg border bg-background px-3 py-2" value={aadhaarPayBankIIN} onChange={(event) => setAadhaarPayBankIIN(event.target.value)}><option value="">Select bank from Aadhaar Pay IIN list</option>{aadhaarPayBanks.map((row) => <option key={row.iinno} value={row.iinno}>{row.bankName}</option>)}</select></label>}
        <label className="grid gap-1 text-sm"><span>Scanner type</span><select className="rounded-lg border bg-background px-3 py-2" value={device} onChange={(e) => setDevice(e.target.value as DeviceBrand)}><option value="mantra">Mantra</option><option value="morpho">Morpho</option><option value="startek">Startek</option></select></label>
        <label className="grid gap-1 text-sm"><span>Scanner serial number</span><input className="rounded-lg border bg-background px-3 py-2" value={serial} onChange={(e) => setSerial(e.target.value)} /></label>
        <button disabled={busy || !serial} onClick={scan} className="rounded-xl border px-4 py-3 font-semibold">{busy ? 'Connecting to scanner…' : pid ? 'Fingerprint captured · scan again' : 'Scan retailer fingerprint'}</button>
        {pid && <button disabled={busy || (currentStep === 'ekyc_biometric' && !form.bankIIN) || (currentStep === 'twofa' && authServiceType === 'AP' && !aadhaarPayBankIIN)} onClick={() => run(async () => { await rememberDevice(); await call(currentStep === 'twofa' ? '2fa' : 'ekyc/biometric', { captureResponse: pid, deviceIMEI: serial, bankIIN: currentStep === 'twofa' && authServiceType === 'AP' ? aadhaarPayBankIIN : form.bankIIN, ...(currentStep === 'twofa' ? { serviceType: authServiceType } : {}), ...coords }); setPid(''); })} className="btn-primary rounded-xl px-4 py-3 font-semibold">{currentStep === 'twofa' ? `Authenticate ${authServiceType === 'AP' ? 'Aadhaar Pay' : 'AEPS'} for today` : 'Complete eKYC'}</button>}
        {currentStep === 'ekyc_biometric' && <div className="grid gap-2 sm:grid-cols-2"><button disabled={busy} onClick={() => run(async () => { const result = await call('ekyc/status-check', { kycType: 'EKYC' }); setKycMessage(`eKYC: ${result.data?.message || 'status returned'}`); return result; })} className="rounded-xl border px-3 py-2 text-sm">Check Fingpay eKYC status</button><button disabled={busy} onClick={() => run(async () => { const result = await call('ekyc/status-check', { kycType: 'BeKYC' }); setKycMessage(`Bank KYC: ${result.data?.message || 'status returned'}`); return result; })} className="rounded-xl border px-3 py-2 text-sm">Check bank KYC status</button><button disabled={busy || !serial} onClick={() => run(async () => { await rememberDevice(); const result = await call('ekyc/send-otp', { ...coords, deviceIMEI: serial }); setPid(''); setOtp(''); setStep('ekyc'); setOtpSent(Boolean(result.success)); toast.success('Fresh eKYC OTP sent.'); })} className="rounded-xl border px-3 py-2 text-sm">Send fresh eKYC OTP</button><button disabled={busy} onClick={() => run(async () => { await call('reset-step', { targetStep: 'register' }); setOtp(''); setOtpSent(false); setPid(''); setStep('register'); })} className="rounded-xl border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Edit registration / bank details</button></div>}
        {currentStep === 'twofa' && <button disabled={busy} onClick={() => run(async () => { await call('reset-step', { targetStep: 'ekyc' }); setOtp(''); setOtpSent(false); setPid(''); setStep('ekyc'); })} className="rounded-xl border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Redo merchant eKYC</button>}
        {!!kycMessage && <p className="rounded-lg bg-muted p-3 text-sm">{kycMessage}</p>}
      </div> : <div className="grid gap-4"><p>Merchant eKYC and today’s Fingpay login are complete.</p><button onClick={onClose} className="btn-primary rounded-xl px-4 py-3 font-semibold">Continue</button></div>}
      {busy && <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="animate-spin" size={16} />Contacting Fingpay…</p>}
    </div>
    {!!error && <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-modal="true" aria-labelledby="fingpay-error-title" aria-describedby="fingpay-error-message">
      <div className="w-full max-w-md rounded-2xl border bg-background p-5 shadow-2xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div><h3 id="fingpay-error-title" className="text-lg font-semibold">{panBlocked ? 'PAN verification blocked' : 'Fingpay request needs attention'}</h3><p id="fingpay-error-message" className="mt-2 text-sm text-muted-foreground">{error}</p></div>
          <button onClick={dismissError} className="shrink-0 rounded-lg p-2" aria-label="Close error"><X size={18} /></button>
        </div>
        {providerDiagnostic && <div className="mb-4 rounded-xl border bg-muted/40 p-3 text-xs text-muted-foreground"><p className="font-semibold text-foreground">Provider response details</p><p className="mt-1">HTTP {providerDiagnostic.httpStatus}{providerDiagnostic.error ? ` · ${providerDiagnostic.error}` : ''}</p>{providerDiagnostic.path && <p className="mt-1 break-all">Endpoint: {providerDiagnostic.path}</p>}{providerDiagnostic.timestamp && <p className="mt-1">Provider timestamp: {providerDiagnostic.timestamp}</p>}</div>}
        {errorNextStep ? <button disabled={busy} onClick={continueToErrorStep} className="btn-primary w-full rounded-xl px-4 py-3 font-semibold">Continue to {errorNextStep === 'register' ? 'merchant registration' : errorNextStep === 'ekyc' ? 'merchant eKYC' : 'daily Fingpay login'}</button> : panBlocked ? <Link to="/support" onClick={onClose} className="btn-primary block w-full rounded-xl px-4 py-3 text-center font-semibold">Contact support</Link> : <button onClick={dismissError} className="btn-primary w-full rounded-xl px-4 py-3 font-semibold">Okay</button>}
        {errorNextStep && <button onClick={dismissError} className="mt-2 w-full rounded-xl border px-4 py-3 font-semibold">Close</button>}
      </div>
    </div>}
    {scanStatus !== 'closed' && <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[3px]" role="dialog" aria-modal="true" aria-labelledby="fingerprint-scan-title" aria-describedby="fingerprint-scan-message">
      <div className="w-full max-w-sm overflow-hidden rounded-[28px] border border-white/60 bg-background p-6 text-center shadow-[0_24px_80px_-20px_rgba(18,16,38,0.55)] sm:p-8">
        <div className="relative mx-auto mb-5 grid size-28 place-items-center">
          {scanStatus === 'scanning' ? <>
            <span className="absolute inset-0 rounded-full border border-primary/20 motion-safe:animate-ping" />
            <span className="absolute inset-2 rounded-full border border-primary/30 motion-safe:animate-pulse" />
            <span className="absolute inset-4 rounded-full bg-primary/10" />
            <Fingerprint className="relative size-14 text-primary motion-safe:animate-pulse" strokeWidth={1.6} />
          </> : <>
            <span className="absolute inset-2 rounded-full bg-emerald-500/10 ring-1 ring-emerald-500/20" />
            <Fingerprint className="relative size-14 text-emerald-600 dark:text-emerald-400" strokeWidth={1.6} />
            <span className="absolute bottom-1 right-1 grid size-9 place-items-center rounded-full bg-emerald-500 text-white shadow-lg ring-4 ring-background motion-safe:animate-in motion-safe:zoom-in-50">
              <Check size={19} strokeWidth={3} />
            </span>
          </>}
        </div>
        <h3 id="fingerprint-scan-title" className="text-xl font-semibold tracking-tight">
          {scanStatus === 'scanning' ? 'Place your finger on the scanner' : 'Fingerprint captured'}
        </h3>
        <p id="fingerprint-scan-message" aria-live="polite" className="mx-auto mt-2 max-w-xs text-sm leading-6 text-muted-foreground">
          {scanStatus === 'scanning'
            ? 'Keep your finger still on the scanner. We’ll confirm as soon as the capture is complete.'
            : 'Your latest fingerprint scan is ready. Continue with this capture or scan again.'}
        </p>
        {scanStatus === 'scanning' ? <div className="mt-6 flex items-center justify-center gap-2 text-sm font-medium text-primary" role="status">
          <Loader2 className="size-4 animate-spin" /> Waiting for fingerprint…
        </div> : <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <button onClick={() => setScanStatus('closed')} className="btn-primary rounded-xl px-4 py-3 font-semibold">Use this fingerprint</button>
          <button onClick={() => { setScanStatus('closed'); void scan(); }} className="rounded-xl border px-4 py-3 font-semibold transition hover:bg-muted">Scan again</button>
        </div>}
      </div>
    </div>}
  </div>;
}
