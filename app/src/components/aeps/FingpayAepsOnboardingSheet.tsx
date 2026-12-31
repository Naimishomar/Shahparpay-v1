import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Input, SelectField } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { Banner, SuccessBanner } from '@/components/ui/Screen';
import { BiometricCapture, useBiometricDevice } from './BiometricCapture';
import { useAction } from '@/hooks/useAsync';
import { coordsPayload } from '@/services/location';
import { providerDeviceName } from './IcchhamatiOnboardingSheet';
import { pickImage, type PickedFile } from '@/services/imagePicker';
import api from '@/services/api';

type Profile = Record<string, string | undefined>;
type FingpayStatus = {
  step?: string;
  merchantLoginId?: string;
  profile?: Profile;
  deviceIMEI?: string;
  deviceName?: string;
  bankIIN?: string;
  ekycProviderStatus?: string;
  bankKycProviderStatus?: string;
  ekycOtpSent?: boolean;
  isDailyAuthDoneToday?: boolean;
};

const callOk = (response: any, fallback: string) => {
  if (!response?.success) throw new Error(response?.message || fallback);
  return response;
};

/** Direct Fingpay merchant onboarding, eKYC and daily biometric authentication. */
export const FingpayAepsOnboardingSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  status: FingpayStatus | null;
  onChanged: () => void;
}> = ({ visible, onClose, status, onChanged }) => {
  const step = status?.step === 'ready' && !status.isDailyAuthDoneToday ? 'twofa' : status?.step || 'register';
  const title = step === 'register' ? 'Fingpay merchant registration'
    : step === 'ekyc' ? 'Fingpay merchant eKYC'
      : step === 'ekyc_biometric' ? 'Complete Fingpay eKYC'
        : step === 'twofa' ? 'Fingpay daily login'
          : 'Fingpay AEPS is ready';
  const [form, setForm] = useState({
    merchantLoginId: status?.merchantLoginId || '', merchantLoginPin: '', shopAddress: status?.profile?.shopAddress || '',
    city: status?.profile?.city || '', district: status?.profile?.district || '', state: status?.profile?.state || '', stateCode: '',
    pincode: '', bankName: '', bankIIN: status?.bankIIN || '', accountNumber: '', ifsc: '', branch: '', accountName: '', companyType: '',
  });
  const [companyTypes, setCompanyTypes] = useState<{ code: string; label: string }[]>([]);
  const [companyTypesOpen, setCompanyTypesOpen] = useState(false);
  const [banks, setBanks] = useState<{ iinno: string; bankName: string }[]>([]);
  const [banksOpen, setBanksOpen] = useState(false);
  const [states, setStates] = useState<{ code: string; label: string }[]>([]);
  const [statesOpen, setStatesOpen] = useState(false);
  const [images, setImages] = useState<{ merchantPanImage: PickedFile | null; maskedAadharImage: PickedFile | null; backgroundImageOfShop: PickedFile | null }>({ merchantPanImage: null, maskedAadharImage: null, backgroundImageOfShop: null });
  const [serial, setSerial] = useState(status?.deviceIMEI || '');
  const { device, setDevice } = useBiometricDevice();
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(Boolean(status?.ekycOtpSent));
  const [pidData, setPidData] = useState<string | null>(null);
  const action = useAction(async (run: () => Promise<any>, advance = true) => {
    const response = callOk(await run(), 'Fingpay request failed. Please retry.');
    if (advance) onChanged();
    return response;
  });

  useEffect(() => {
    setOtpSent(Boolean(status?.ekycOtpSent));
    setSerial((current) => current || status?.deviceIMEI || '');
    setForm((current) => ({ ...current, bankIIN: current.bankIIN || status?.bankIIN || '', merchantLoginId: status?.merchantLoginId || current.merchantLoginId }));
  }, [status?.ekycOtpSent, status?.deviceIMEI, status?.merchantLoginId]);

  useEffect(() => {
    api.fingpayAepsCompanyTypes().then((response) => {
      if (response?.success && Array.isArray(response.data)) setCompanyTypes(response.data);
    }).catch(() => {});
    api.fingpayAepsBanks().then((response) => {
      if (response?.success && Array.isArray(response.data)) setBanks(response.data);
    }).catch(() => {});
    api.fingpayAepsStates().then((response) => {
      if (response?.success && Array.isArray(response.data)) {
        setStates(response.data);
        setForm((current) => {
          if (current.stateCode) return current;
          const found = response.data.find((row: any) => row.label.toLowerCase() === String(status?.profile?.state || '').toLowerCase());
          return found ? { ...current, state: found.label, stateCode: found.code } : current;
        });
      }
    }).catch(() => {});
  }, []);

  const saveDevice = async () => {
    if (!serial.trim()) throw new Error('Enter the scanner serial number.');
    const response = callOk(await api.fingpayAepsStep('device', {
      deviceIMEI: serial.trim(), deviceName: providerDeviceName(device),
    }), 'Could not save the scanner.');
    return response;
  };

  const error = action.error ? <Banner tone="error" message={action.error} /> : null;
  const field = (key: keyof typeof form, label: string, props: Record<string, any> = {}) => (
    <Input label={label} required value={form[key]} onChangeText={(value) => setForm((old) => ({ ...old, [key]: value }))} {...props} />
  );
  const chooseDocument = async (key: keyof typeof images, label: string) => {
    const file = await pickImage('library', label);
    if (file) setImages((current) => ({ ...current, [key]: file }));
  };
  const documentButton = (key: keyof typeof images, label: string) => <Button icon="image-outline" variant="outline" fullWidth onPress={() => action.run(() => chooseDocument(key, label), false)}>{images[key] ? `${label}: selected` : `Choose ${label}`}</Button>;

  return (
    <Sheet visible={visible} onClose={onClose} title={title} subtitle="Fingpay direct AEPS onboarding" icon="shield-account-outline">
      {step === 'register' ? (
        <View style={{ gap: 12 }}>
          <Text>Fingpay merchant credentials are separate from Shahparpay login. Set the merchant login ID and PIN you want to use.</Text>
          {field('merchantLoginId', 'Merchant login ID', { editable: false, autoCapitalize: 'none' })}
          <View style={{ gap: 4 }}>
            <Input label="Merchant PIN" required value={form.merchantLoginPin} onChangeText={(value) => setForm((old) => ({ ...old, merchantLoginPin: value.replace(/\D/g, '').slice(0, 4) }))} keyboardType="number-pad" secureTextEntry maxLength={4} />
            <Text style={{ fontSize: 12, opacity: 0.7 }}>Create a 4-digit PIN for this merchant</Text>
          </View>
          {field('shopAddress', 'Shop address')}
          {field('city', 'City')}
          {field('district', 'District')}
          <View>
            <SelectField label="State" required value={form.state} placeholder={states.length ? 'Select Fingpay state' : 'Loading Fingpay states…'} open={statesOpen} onPress={() => setStatesOpen((open) => !open)} />
            {statesOpen && <ScrollView style={{ maxHeight: 180 }} nestedScrollEnabled>{states.map((row) => <Pressable key={row.code} onPress={() => { setForm((old) => ({ ...old, state: row.label, stateCode: row.code })); setStatesOpen(false); }} style={{ paddingVertical: 10 }}><Text>{row.label}</Text></Pressable>)}</ScrollView>}
          </View>
          {field('pincode', 'Shop pincode', { keyboardType: 'number-pad', maxLength: 6 })}
          <View>
            <SelectField label="Business type" required value={companyTypes.find((row) => row.code === form.companyType)?.label} placeholder={companyTypes.length ? 'Select business type' : 'Loading Fingpay types…'} open={companyTypesOpen} onPress={() => setCompanyTypesOpen((open) => !open)} />
            {companyTypesOpen && <ScrollView style={{ maxHeight: 180 }} nestedScrollEnabled>{companyTypes.map((row) => (
              <Pressable key={row.code} onPress={() => { setForm((old) => ({ ...old, companyType: row.code })); setCompanyTypesOpen(false); }} style={{ paddingVertical: 10 }}><Text>{row.label}</Text></Pressable>
            ))}</ScrollView>}
          </View>
          {!companyTypes.length && <Text>Fingpay business types could not be loaded. Refresh this sheet before submitting.</Text>}
          <View>
            <SelectField label="Aadhaar-linked bank and settlement bank" required value={banks.find((row) => row.iinno === form.bankIIN)?.bankName || form.bankName} placeholder={banks.length ? 'Select bank from Fingpay IIN list' : 'Loading Fingpay banks…'} open={banksOpen} onPress={() => setBanksOpen((open) => !open)} />
            {banksOpen && <ScrollView style={{ maxHeight: 180 }} nestedScrollEnabled>{banks.map((row) => <Pressable key={row.iinno} onPress={() => { setForm((old) => ({ ...old, bankIIN: row.iinno, bankName: row.bankName })); setBanksOpen(false); }} style={{ paddingVertical: 10 }}><Text>{row.bankName}</Text></Pressable>)}</ScrollView>}
          </View>
          {field('accountNumber', 'Settlement account number', { keyboardType: 'number-pad', maxLength: 18 })}
          {field('ifsc', 'IFSC (11 characters)', { autoCapitalize: 'characters', maxLength: 11 })}
          {field('branch', 'Bank branch')}
          {field('accountName', 'Account holder name')}
          <Text>Fingpay needs clear PAN, masked Aadhaar and shop-front images for merchant onboarding.</Text>
          {documentButton('merchantPanImage', 'Merchant PAN image')}
          {documentButton('maskedAadharImage', 'Masked Aadhaar image')}
          {documentButton('backgroundImageOfShop', 'Shop-front photo')}
          {error}
          <Button icon="content-save-outline" loading={action.pending} disabled={!form.bankIIN || !form.stateCode || !images.merchantPanImage || !images.maskedAadharImage || !images.backgroundImageOfShop} fullWidth onPress={() => action.run(async () => api.fingpayAepsRegister({ ...form, bankName: banks.find((bank) => bank.iinno === form.bankIIN)?.bankName || form.bankName, ...(await coordsPayload()) }, images as any))}>
            Submit Fingpay registration
          </Button>
        </View>
      ) : step === 'ekyc' ? (
        <View style={{ gap: 12 }}>
          <Text>Fingpay sends a one-time verification code to the merchant&apos;s registered mobile.</Text>
          {otpSent && <Input label="eKYC OTP" required value={otp} onChangeText={(v) => setOtp(v.replace(/\D/g, '').slice(0, 8))} keyboardType="number-pad" maxLength={8} />}
          {error}
          {!otpSent ? (
            <Button icon="send-outline" loading={action.pending} fullWidth onPress={() => action.run(async () => { await saveDevice(); const result = await api.fingpayAepsStep('ekyc/send-otp', { ...(await coordsPayload()), deviceIMEI: serial }); setOtpSent(Boolean(result?.success)); return result; }, false)}>Send eKYC OTP</Button>
          ) : (
            <Button icon="check" loading={action.pending} disabled={otp.length < 4} fullWidth onPress={() => action.run(() => api.fingpayAepsStep('ekyc/verify-otp', { otp }))}>Verify OTP</Button>
          )}
          <Input label="Scanner serial number" required value={serial} onChangeText={setSerial} autoCapitalize="characters" />
        </View>
      ) : step === 'ekyc_biometric' || step === 'twofa' ? (
        <View style={{ gap: 12 }}>
          {step === 'ekyc_biometric' && !form.bankIIN && <View><SelectField label="Retailer Aadhaar-linked bank" required value={banks.find((row) => row.iinno === form.bankIIN)?.bankName} placeholder={banks.length ? 'Select Fingpay bank' : 'Loading Fingpay banks…'} open={banksOpen} onPress={() => setBanksOpen((open) => !open)} />{banksOpen && <ScrollView style={{ maxHeight: 180 }} nestedScrollEnabled>{banks.map((row) => <Pressable key={row.iinno} onPress={() => { setForm((old) => ({ ...old, bankIIN: row.iinno, bankName: row.bankName })); setBanksOpen(false); }} style={{ paddingVertical: 10 }}><Text>{row.bankName}</Text></Pressable>)}</ScrollView>}</View>}
          <Text>{step === 'twofa' ? 'Scan the retailer’s own fingerprint to authenticate AEPS for today.' : 'Scan the retailer’s own fingerprint to finish merchant eKYC.'}</Text>
          <Input label="Scanner serial number" required value={serial} onChangeText={setSerial} autoCapitalize="characters" />
          <BiometricCapture device={device} onDeviceChange={setDevice} pidData={pidData} onCaptured={setPidData} options={step === 'ekyc_biometric' ? { wadh: 'E0jzJ/P8UopUHAieZn8CKqS4WPMi5ZSYXgfnlfkWjrc=' } : undefined} label="Scan your fingerprint" confirmMessage="Place the retailer’s own finger on the scanner." blockedReason={serial.trim() ? null : 'Enter the scanner serial number first.'} />
          {error}
          <Button icon="shield-check-outline" loading={action.pending} disabled={!pidData} fullWidth onPress={() => action.run(async () => {
            await saveDevice();
            const captureResponse = pidData;
            setPidData(null);
            return api.fingpayAepsStep(step === 'twofa' ? '2fa' : 'ekyc/biometric', { captureResponse, deviceIMEI: serial, bankIIN: form.bankIIN, ...(await coordsPayload()) });
          })}>{step === 'twofa' ? 'Authenticate for today' : 'Complete merchant eKYC'}</Button>
          {step === 'ekyc_biometric' && <View style={{ gap: 8 }}><Button icon="refresh" loading={action.pending} fullWidth onPress={() => action.run(() => api.fingpayAepsStep('ekyc/status-check', {}))}>Check Fingpay eKYC status</Button><Button icon="bank-check" loading={action.pending} fullWidth onPress={() => action.run(() => api.fingpayAepsStep('ekyc/status-check', { kycType: 'BeKYC' }))}>Check settlement bank KYC</Button></View>}
          {!!status?.ekycProviderStatus && <Text>eKYC status: {status.ekycProviderStatus}</Text>}
          {!!status?.bankKycProviderStatus && <Text>Bank KYC status: {status.bankKycProviderStatus}</Text>}
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <SuccessBanner message="Fingpay merchant eKYC and daily login are complete." />
          <Button icon="check" fullWidth onPress={onClose}>Continue</Button>
        </View>
      )}
    </Sheet>
  );
};
