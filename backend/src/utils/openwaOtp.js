import axios from 'axios';

const config = () => {
  const baseUrl = process.env.OPENWA_BASE_URL?.replace(/\/+$/, '');
  const appSlug = process.env.OPENWA_APP_SLUG;
  const apiKey = process.env.OPENWA_API_KEY;
  if (!baseUrl || !appSlug || !apiKey) return null;
  return { baseUrl, appSlug, apiKey };
};

export const normalizeIndianMobile = (phone) => {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return digits;
  return null;
};

const request = async (path, body) => {
  const settings = config();
  if (!settings) throw new Error('WhatsApp OTP is not configured on the server.');
  const url = `${settings.baseUrl}/api/v1/apps/${encodeURIComponent(settings.appSlug)}/${path}`;
  return axios.post(url, body, {
    timeout: 10000,
    headers: { 'Content-Type': 'application/json', 'x-api-key': settings.apiKey },
  });
};

export const sendWhatsAppOtp = async (phone) => {
  const normalizedPhone = normalizeIndianMobile(phone);
  if (!normalizedPhone) throw new Error('A valid Indian mobile number is required.');
  const response = await request('send-otp', { phone: normalizedPhone });
  return response.data?.success !== false;
};

export const verifyWhatsAppOtp = async (phone, otp) => {
  const normalizedPhone = normalizeIndianMobile(phone);
  if (!normalizedPhone || !/^\d{6,8}$/.test(String(otp ?? ''))) return false;
  try {
    const response = await request('verify-otp', { phone: normalizedPhone, otp: String(otp) });
    // OpenWA returns `{ ok: true, verified: true }` on success; accept the
    // older `success: true` shape too for compatible OTP gateways.
    return (response.data?.ok === true && response.data?.verified === true) || response.data?.success === true;
  } catch (error) {
    if (error.response) return false;
    throw error;
  }
};
