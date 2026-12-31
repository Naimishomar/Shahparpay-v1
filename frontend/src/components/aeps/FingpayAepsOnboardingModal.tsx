import { useEffect, useState } from 'react';
import axios from 'axios';
import { Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { captureBiometric, type DeviceBrand } from '../../utils/rdService';

type Props = {
  open: boolean;
  status: any;
  location?: { latitude?: number; longitude?: number } | null;
  onClose: () => void;
  onChanged: () => void;
};

const api = `${import.meta.env.VITE_BACKEND_URL}/api/aeps/fingpay`;
const tokenConfig = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });

export default function FingpayAepsOnboardingModal({ open, status, location, onClose, onChanged }: Props) {
  const [step, setStep] = useState(status?.step || 'register');
  const [busy, setBusy] = useState(false);
  const [device, setDevice] = useState<DeviceBrand>('mantra');
  const [serial, setSerial] = useState(status?.deviceIMEI || '');
  const [pid, setPid] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(Boolean(status?.ekycOtpSent));
  const [types, setTypes] = useState<{ code: string; label: string }[]>([]);
  const [form, setForm] = useState({ merchantLoginId: status?.merchantLoginId || '', merchantLoginPin: '', shopAddress: '', city: '', district: '', state: '', stateCode: '', pincode: '', bankName: '', bankIIN: status?.bankIIN || '', accountNumber: '', ifsc: '', branch: '', accountName: '', companyType: '' });
  const [error, setError] = useState('');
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
  }, [open, status?.step, status?.deviceIMEI, status?.ekycOtpSent, status?.merchantLoginId]);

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
    setBusy(true); setError(''); setErrorNextStep(null);
    try { await action(); await onChanged(); }
    catch (e: any) {
      setError(e?.response?.data?.message || e?.message || 'Fingpay request failed.');
      const nextStep = e?.response?.data?.data?.step;
      setErrorNextStep(nextStep === 'register' || nextStep === 'ekyc' || nextStep === 'twofa' ? nextStep : null);
      if (nextStep === 'register' || nextStep === 'ekyc' || nextStep === 'twofa') {
        try { await onChanged(); } catch { /* ignore refresh error */ }
      }
    }
    finally { setBusy(false); }
  };
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((value) => ({ ...value, [key]: key === 'ifsc' ? event.target.value.toUpperCase().slice(0, 11) : event.target.value }));
  const field = (key: keyof typeof form, label: string, type = 'text', maxLength?: number) => <label className="grid min-w-0 gap-1 text-sm"><span className="min-w-0">{label}</span><input className="w-full min-w-0 max-w-full rounded-lg border bg-background px-3 py-2" value={form[key]} onChange={set(key)} type={type} maxLength={maxLength} /></label>;
  const chooseImage = (key: keyof typeof images) => async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Choose an image file.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('Each Fingpay document image must be 5 MB or smaller.'); return; }
    setImages((value) => ({ ...value, [key]: file }));
  };
  const imageField = (key: keyof typeof images, label: string) => <label className="grid min-w-0 gap-1 text-sm"><span className="min-w-0">{label} (image, max 5 MB)</span><input type="file" accept="image/*" onChange={chooseImage(key)} className="w-full min-w-0 max-w-full rounded-lg border bg-background px-3 py-2 text-xs" />{images[key] && <span className="break-all text-xs text-muted-foreground">Selected: {images[key]?.name}</span>}</label>;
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
    setError('');
    try {
      const options = currentStep === 'ekyc_biometric'
        ? { device, wadh: 'E0jzJ/P8UopUHAieZn8CKqS4WPMi5ZSYXgfnlfkWjrc=' }
        : { device };
      setPid((await captureBiometric(options)).pidData);
    }
    catch (e: any) { setError(e?.message || 'Fingerprint capture failed.'); }
  };
  const currentStep = step === 'ready' && !status?.isDailyAuthDoneToday ? 'twofa' : step;
  const dismissError = () => { setError(''); setErrorNextStep(null); };
  const panBlocked = /pan\s+is\s+blocked|blocked\s+pan/i.test(error);
  const continueToErrorStep = () => {
    if (errorNextStep) setStep(errorNextStep);
    if (errorNextStep === 'ekyc' || errorNextStep === 'register') { setOtpSent(false); setOtp(''); }
    setPid('');
    dismissError();
  };

  return <div className="fixed inset-0 z-[100] flex items-end justify-center overflow-hidden bg-black/50 p-2 sm:items-center sm:p-5">
    <div className="no-scrollbar max-h-[92dvh] w-full min-w-0 max-w-xl overflow-x-hidden overflow-y-auto rounded-2xl border bg-background p-5 shadow-2xl">
      <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-semibold">{currentStep === 'register' ? 'Fingpay merchant registration' : currentStep === 'ekyc' ? 'Fingpay eKYC' : currentStep === 'ekyc_biometric' ? 'Complete merchant eKYC' : currentStep === 'twofa' ? 'Fingpay daily login' : 'Fingpay AEPS ready'}</h2><p className="text-sm text-muted-foreground">Fingpay direct AEPS onboarding</p></div><button onClick={onClose} className="rounded-lg p-2" aria-label="Close"><X size={18} /></button></div>
      {currentStep === 'register' ? <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-sm"><span className="min-w-0">Merchant login ID</span><input className="w-full min-w-0 max-w-full cursor-not-allowed rounded-lg border bg-muted/50 px-3 py-2 text-muted-foreground" value={form.merchantLoginId} readOnly disabled /></label>
        <label className="grid min-w-0 gap-1 text-sm"><span className="min-w-0">Merchant PIN</span><input className="w-full min-w-0 max-w-full rounded-lg border bg-background px-3 py-2" value={form.merchantLoginPin} onChange={(e) => setForm((value) => ({ ...value, merchantLoginPin: e.target.value.replace(/\D/g, '').slice(0, 4) }))} type="password" inputMode="numeric" maxLength={4} /><span className="text-xs text-muted-foreground">Create a 4-digit PIN for this merchant</span></label>
        {field('shopAddress', 'Shop address')}{field('city', 'City')}{field('district', 'District')}
        <label className="grid min-w-0 gap-1 text-sm"><span>State</span><select className="w-full min-w-0 max-w-full rounded-lg border bg-background px-3 py-2" value={form.stateCode} onChange={(event) => { const row = states.find((item) => item.code === event.target.value); setForm((value) => ({ ...value, state: row?.label || '', stateCode: event.target.value })); }}><option value="">Select Fingpay state</option>{states.map((row) => <option key={row.code} value={row.code}>{row.label}</option>)}</select></label>
        {field('pincode', 'Shop pincode', 'number')}
        <label className="grid min-w-0 gap-1 text-sm"><span className="min-w-0">Aadhaar-linked bank (also used for settlement)</span><select className="w-full min-w-0 max-w-full rounded-lg border bg-background px-3 py-2" value={form.bankIIN} onChange={(event) => { const bank = banks.find((row) => row.iinno === event.target.value); setForm((value) => ({ ...value, bankIIN: event.target.value, bankName: bank?.bankName || '' })); }}><option value="">Select bank from Fingpay IIN list</option>{banks.map((row) => <option key={row.iinno} value={row.iinno}>{row.bankName}</option>)}</select></label>
        {field('accountNumber', 'Account number', 'number')}
        {field('ifsc', 'IFSC (11 characters)', 'text', 11)}{field('branch', 'Bank branch')}{field('accountName', 'Account holder name')}
        {imageField('merchantPanImage', 'Merchant PAN card')}{imageField('maskedAadharImage', 'Masked Aadhaar card')}{imageField('backgroundImageOfShop', 'Shop front photo')}
        <label className="grid gap-1 text-sm sm:col-span-2"><span>Business type</span><select className="rounded-lg border bg-background px-3 py-2" value={form.companyType} onChange={set('companyType')}><option value="">Select Fingpay business type</option>{types.map((row) => <option key={row.code} value={row.code}>{row.label}</option>)}</select></label>
        <button disabled={busy || !types.length || !form.bankIIN || !form.stateCode || !images.merchantPanImage || !images.maskedAadharImage || !images.backgroundImageOfShop} onClick={() => run(registerMerchant)} className="btn-primary rounded-xl px-4 py-3 font-semibold disabled:opacity-50 sm:col-span-2">Submit registration</button>
      </div> : currentStep === 'ekyc' ? <div className="grid gap-3">
        <label className="grid gap-1 text-sm"><span>Scanner serial number</span><input className="rounded-lg border bg-background px-3 py-2" value={serial} onChange={(e) => setSerial(e.target.value)} /></label>
        {otpSent && <label className="grid gap-1 text-sm"><span>eKYC OTP</span><input className="rounded-lg border bg-background px-3 py-2" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 8))} inputMode="numeric" /></label>}
        {!otpSent ? <button disabled={busy || !serial} onClick={() => run(async () => { await rememberDevice(); const result = await call('ekyc/send-otp', { ...coords, deviceIMEI: serial }); setOtpSent(Boolean(result.success)); })} className="btn-primary rounded-xl px-4 py-3 font-semibold">Send eKYC OTP</button> : <div className="grid gap-2 sm:grid-cols-2"><button disabled={busy || otp.length < 4} onClick={() => run(() => call('ekyc/verify-otp', { otp }))} className="btn-primary rounded-xl px-4 py-3 font-semibold">Verify OTP</button><button disabled={busy || !serial} onClick={() => run(async () => { await rememberDevice(); const result = await call('ekyc/send-otp', { ...coords, deviceIMEI: serial }); setOtp(''); setOtpSent(Boolean(result.success)); toast.success('Fresh eKYC OTP sent.'); })} className="rounded-xl border px-4 py-3 font-semibold">Resend eKYC OTP</button></div>}
        <button disabled={busy} onClick={() => run(async () => { await call('reset-step', { targetStep: 'register' }); setOtp(''); setOtpSent(false); setPid(''); setStep('register'); })} className="rounded-xl border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Edit registration / bank details</button>
      </div> : currentStep === 'ekyc_biometric' || currentStep === 'twofa' ? <div className="grid gap-3">
        {currentStep === 'ekyc_biometric' && !form.bankIIN && <label className="grid gap-1 text-sm"><span>Retailer Aadhaar linked bank</span><select className="rounded-lg border bg-background px-3 py-2" value={form.bankIIN} onChange={(event) => { const bank = banks.find((row) => row.iinno === event.target.value); setForm((value) => ({ ...value, bankIIN: event.target.value, bankName: bank?.bankName || '' })); }}><option value="">Select bank from Fingpay IIN list</option>{banks.map((row) => <option key={row.iinno} value={row.iinno}>{row.bankName}</option>)}</select></label>}
        <label className="grid gap-1 text-sm"><span>Scanner type</span><select className="rounded-lg border bg-background px-3 py-2" value={device} onChange={(e) => setDevice(e.target.value as DeviceBrand)}><option value="mantra">Mantra</option><option value="morpho">Morpho</option><option value="startek">Startek</option></select></label>
        <label className="grid gap-1 text-sm"><span>Scanner serial number</span><input className="rounded-lg border bg-background px-3 py-2" value={serial} onChange={(e) => setSerial(e.target.value)} /></label>
        <button disabled={busy || !serial} onClick={scan} className="rounded-xl border px-4 py-3 font-semibold">{pid ? 'Fingerprint captured · scan again' : 'Scan retailer fingerprint'}</button>
        {pid && <button disabled={busy || (currentStep === 'ekyc_biometric' && !form.bankIIN)} onClick={() => run(async () => { await rememberDevice(); await call(currentStep === 'twofa' ? '2fa' : 'ekyc/biometric', { captureResponse: pid, deviceIMEI: serial, bankIIN: form.bankIIN, ...coords }); setPid(''); })} className="btn-primary rounded-xl px-4 py-3 font-semibold">{currentStep === 'twofa' ? 'Authenticate for today' : 'Complete eKYC'}</button>}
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
        {errorNextStep ? <button disabled={busy} onClick={continueToErrorStep} className="btn-primary w-full rounded-xl px-4 py-3 font-semibold">Continue to {errorNextStep === 'register' ? 'merchant registration' : errorNextStep === 'ekyc' ? 'merchant eKYC' : 'daily Fingpay login'}</button> : panBlocked ? <Link to="/support" onClick={onClose} className="btn-primary block w-full rounded-xl px-4 py-3 text-center font-semibold">Contact support</Link> : <button onClick={dismissError} className="btn-primary w-full rounded-xl px-4 py-3 font-semibold">Okay</button>}
        {errorNextStep && <button onClick={dismissError} className="mt-2 w-full rounded-xl border px-4 py-3 font-semibold">Close</button>}
      </div>
    </div>}
  </div>;
}
