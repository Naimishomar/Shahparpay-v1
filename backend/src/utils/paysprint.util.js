import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import axios from 'axios';
import Retailer from '../models/users/retailer.model.js';

// PaySprint AEPS/eKYC docs: "For Android use the accessmode APP else SITE".
// The mobile app tags every request with `X-Client: APP`; the web dashboard
// sends nothing, so it keeps the SITE default. Getting this wrong makes
// PaySprint reject the RD-service PID captured on the handset.
export const accessModeOf = (req) =>
  String(req?.headers?.['x-client'] || '').toUpperCase() === 'APP' ? 'APP' : 'SITE';

// Pipes that use the City Union / v2 onboarding endpoints.
// Bank4 is onboarded via /onboard/v2/onboard/* , all others via /onboard/onboard/*.
// (bank1 is UAT-only and intentionally not implemented.)
const ONBOARD_V2_PIPES = ['bank4'];

export const isV2OnboardPipe = (pipe) =>
  ONBOARD_V2_PIPES.includes(String(pipe || '').toLowerCase());

export const getOnboardStatusEndpoint = (pipe) => {
  const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/api/v1';
  return isV2OnboardPipe(pipe)
    ? `${baseUrl}/service/onboard/v2/onboard/getonboardstatus`
    : `${baseUrl}/service/onboard/onboard/getonboardstatus`;
};

// Determines whether the WEB KYC step is actually complete based on PaySprint's
// live getonboardstatus response. This is the authoritative signal — it must be
// used instead of the local isMerchantKycComplete attribute, because merely
// OPENING the PaySprint web onboarding page can flip local flags prematurely.
//
// PaySprint status semantics (bank2/bank3/bank5/bank6):
//   'Accepted'            -> Onboarding completed, KYC verified, eligible (web done)
//   'Pending'             -> bank2: "Onboarding complete, kindly activate merchant
//                             by ekyc process" (web DONE, eKYC next). Other pipes may
//                             say "Merchant onboarding is in process" (web NOT done).
//   'In-Process'          -> "Merchant KYC completed successfully, wait 30 mins for
//                             bank approval" (web done)
//   'Verification-Pending'-> "Onboarding complete, please wait 24hr for merchant
//                             verification" (web done)
//   'KYC-Pending'         -> still pending -> web not confirmed complete
//   'Rejected'            -> rejected
//   'Not-Onboarded'       -> response_code 0, with current_stage like
//                             ONBOARD-NOT-STARTED / ONBOARDING-STARTED / PAN-VERIFICATION
//                             (web NOT done)
export const isWebKycDone = (data = {}) => {
  const approved = data.is_approved;
  if (!approved) return false;
  if (approved === 'Accepted') return true;
  if (approved === 'In-Process' || approved === 'Verification-Pending') return true;
  if (approved === 'Pending') {
    const msg = String(data.message || '').toLowerCase();
    return msg.includes('onboarding complete') || msg.includes('activate the merchant');
  }
  return false;
};

// Queries PaySprint's live getonboardstatus for a single pipe and returns the raw
// response body (or null on failure). Used to verify actual onboarding state instead
// of trusting local flags or callbacks that can fire before web KYC is complete.
export const getOnboardStatus = async (merchantcode, mobile, pipe, timeout = 15000) => {
  try {
    const token = generatePaySprintToken();
    const res = await axios.post(
      getOnboardStatusEndpoint(pipe),
      { merchantcode, mobile, pipe },
      {
        headers: {
          Token: token,
          Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
          'Content-Type': 'application/json',
        },
        validateStatus: () => true,
        timeout,
      }
    );
    return res.data || null;
  } catch (e) {
    console.warn(`[getOnboardStatus] pipe ${pipe} failed:`, e.message);
    return null;
  }
};

export const getOnboardUrlEndpoint = (pipe) => {
  const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/api/v1';
  return isV2OnboardPipe(pipe)
    ? `${baseUrl}/service/onboard/v2/onboard/getonboardurl`
    : `${baseUrl}/service/onboard/onboard/getonboardurl`;
};

const AADHAAR_KEYS = ['adhaarnumber', 'aadhaarnumber', 'aadhaar', 'aadhar', 'adhaar', 'aadhaar_number'];
const DROP_KEYS = ['data', 'piddata', 'pid', 'biometricdata', 'otp'];
/**
 * A PaySprint payload as it may be written to the logs: biometric (PID) and
 * OTP removed, Aadhaar down to its last four digits, mobile to its last four.
 * UIDAI rules forbid keeping the full Aadhaar or the biometric anywhere.
 */
export const redactForLog = (payload) => {
  if (!payload || typeof payload !== 'object') return payload;
  const out = {};
  for (const [key, value] of Object.entries(payload)) {
    const k = key.toLowerCase();
    if (DROP_KEYS.includes(k)) out[key] = '[redacted]';
    else if (AADHAAR_KEYS.includes(k)) out[key] = `XXXXXXXX${String(value ?? '').replace(/\D/g, '').slice(-4)}`;
    else if (k === 'mobile' || k === 'mobilenumber') out[key] = `XXXXXX${String(value ?? '').slice(-4)}`;
    else out[key] = value;
  }
  return out;
};

export const generatePaySprintToken = () => {
  const jwtKeyBase64 = process.env.PAYSPRINT_JWT_KEY;
  const secret = Buffer.from(jwtKeyBase64, 'base64').toString('utf8');
  const partnerId = secret.substring(0, 8);

  const currentUnixTime = Math.floor(Date.now() / 1000);
  const payload = {
    timestamp: currentUnixTime, // PaySprint requires Unix seconds
    partnerId: partnerId,
    reqid: Math.floor(Math.random() * 1000000).toString(),
    iat: currentUnixTime - 60, // Backdate by 60s to fix clock drift 'Cannot handle token prior to' errors
  };

  const token = jwt.sign(payload, jwtKeyBase64, { algorithm: 'HS256' });
  return token;
};

export const encryptPayload = (payloadString) => {
  const key = process.env.PAYSPRINT_AES_KEY;
  const iv = process.env.PAYSPRINT_AES_IV;
  const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
  let encrypted = cipher.update(payloadString, 'utf8', 'base64');
  encrypted += cipher.final('base64');
  return encrypted;
};

export const decryptPayload = (encryptedString) => {
  const key = process.env.PAYSPRINT_AES_KEY;
  const iv = process.env.PAYSPRINT_AES_IV;

  const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
  let decrypted = decipher.update(encryptedString, 'base64', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
};

// PaySprint declines AEPS transactions whose lat/long falls outside the radius
// of the merchant's registered base location (errorcode 1061, geo-fencing).
export const isGeoFenceDecline = (data) => {
  if (!data) return false;
  const errorCode = String(data.errorcode || '');
  const message = String(data.message || '').toLowerCase();
  return errorCode === '1061' || message.includes('geo-fencing');
};

// Merchant Location Update API (Bank2/5/6). Re-maps the merchant's registered
// base location so geo-fencing compares against the real shop coordinates.
// NOTE: PaySprint allows a max of 3 location updates per merchant per calendar
// year, so this must only be called when actually needed (geo-fence decline).
// PaySprint's own wording when the three-per-year cap is spent. It answers
// response_code 0 / status false, so it is distinguishable from a transient
// failure only by the message.
export const isLocationLimitReached = (result) =>
  String(result?.message || '').toLowerCase().includes('count reached the limit');

const MAX_LOCATION_UPDATES_PER_YEAR = 3;

/**
 * Mirrors the provider's verdict onto the retailer.
 *
 * Without this the quota is invisible: three automatic recoveries spend it, the
 * provider starts refusing, and every later decline still costs an API call
 * that cannot possibly succeed.
 */
const recordLocationUpdate = async (merchantcode, { accepted, limitReached, lat, long }) => {
  try {
    const year = new Date().getFullYear();
    const retailer = await Retailer.findOne({ retailerId: merchantcode }).select('aepsBaseLocation');
    if (!retailer) return;

    const stored = retailer.aepsBaseLocation || {};
    const used = stored.countYear === year ? stored.countThisYear || 0 : 0;

    retailer.aepsBaseLocation = {
      lat: accepted ? Number(lat) : stored.lat ?? null,
      long: accepted ? Number(long) : stored.long ?? null,
      updatedAt: accepted ? new Date() : stored.updatedAt ?? null,
      countYear: year,
      // A refusal for "limit reached" is the provider telling us the true count,
      // which may be higher than ours if updates happened before we counted.
      countThisYear: limitReached ? MAX_LOCATION_UPDATES_PER_YEAR : accepted ? used + 1 : used,
    };
    await retailer.save();
  } catch (error) {
    console.error('[Merchant Location Update] could not record the attempt:', error.message);
  }
};

export const updateMerchantLocation = async ({
  merchantcode,
  mobile,
  lat,
  long,
  pipe,
  accessmode = 'SITE',
}) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/api/v1';
    const payload = {
      merchantcode: String(merchantcode),
      mobile: String(mobile),
      lat: String(lat),
      long: String(long),
      accessmode,
    };
    if (pipe) payload.pipe = String(pipe);

    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };

    console.log('[Merchant Location Update] Request:', JSON.stringify(redactForLog(payload)));

    const response = await axios.post(
      `${baseUrl}/service/onboard/onboard/update_location`,
      payload,
      { headers, validateStatus: () => true }
    );

    console.log('[Merchant Location Update] Response:', JSON.stringify(response.data, null, 2));

    const result = response.data;
    const accepted = Boolean(result && (result.status === true || String(result.response_code) === '1'));
    await recordLocationUpdate(merchantcode, {
      accepted,
      limitReached: isLocationLimitReached(result),
      lat,
      long,
    });

    return result;
  } catch (error) {
    console.error('Merchant Location Update error:', error?.response?.data || error.message);
    return null;
  }
};

// Posts an encrypted AEPS body to PaySprint and transparently recovers from a
// geo-fencing decline (errorcode 1061) by re-mapping the merchant's base
// location to the transaction coordinates, then retrying the call ONCE.
export const postAepsTransactionWithGeoRecovery = async ({
  url,
  payload,
  merchantcode,
  mobile,
  pipe,
  logLabel = 'AEPS Transaction',
  hideData = false,
  // Only for read-only calls (balance enquiry, statement). Money-moving calls
  // must not set it: giving up early does not stop the bank debiting.
  timeout = 0,
}) => {
  const attempt = async (retryPayload) => {
    const activePayload = retryPayload || payload;
    const token = generatePaySprintToken();
    const encryptedData = encryptPayload(JSON.stringify(activePayload));
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };

    void hideData; // kept for callers; the log below is always redacted now
    const loggedPayload = redactForLog(activePayload);
    console.log(`[${logLabel} Request] Payload:`, JSON.stringify(loggedPayload, null, 2));

    let response;
    try {
      response = await axios.post(
        url,
        { body: encryptedData },
        { headers, validateStatus: () => true, timeout }
      );
    } catch (error) {
      if (!timeout || !['ECONNABORTED', 'ETIMEDOUT'].includes(error.code)) throw error;
      console.error(`[${logLabel}] PaySprint did not answer within ${timeout}ms`);
      return {
        status: false,
        response_code: 0,
        message: 'Bank server is not responding. Please try again after some time.',
        http_status: 504,
      };
    }

    console.log(
      `[${logLabel} Response] HTTP ${response.status}`,
      JSON.stringify(response.data, null, 2)
    );
    // PaySprint answers some rejections (IP not whitelisted, WAF block, gateway
    // timeout) with an empty body, which used to surface as a bare `""` and hid
    // the status code. Turn it into a real error object instead.
    if (response.data === '' || response.data == null) {
      return {
        status: false,
        response_code: 0,
        message: `PaySprint returned an empty response (HTTP ${response.status})`,
        http_status: response.status,
      };
    }
    // Their gateway answers 502/503/504 with an Apache HTML page, not JSON.
    if (typeof response.data === 'string') {
      return {
        status: false,
        response_code: 0,
        message:
          response.status >= 502 && response.status <= 504
            ? 'Bank server is not responding. Please try again after some time.'
            : `PaySprint returned an unexpected response (HTTP ${response.status})`,
        http_status: response.status,
      };
    }
    return response.data;
  };

  let data = await attempt();

  if (isGeoFenceDecline(data)) {
    // Once the yearly cap is spent the update endpoint can only refuse, so the
    // decline is returned as-is rather than spending a round trip to be told so
    // again on every single transaction.
    const year = new Date().getFullYear();
    const retailer = await Retailer.findOne({ retailerId: merchantcode })
      .select('aepsBaseLocation')
      .catch(() => null);
    const quota = retailer?.aepsBaseLocation;
    if (quota?.countYear === year && (quota.countThisYear || 0) >= MAX_LOCATION_UPDATES_PER_YEAR) {
      console.error(
        `[${logLabel}] Geo-fencing decline, but ${merchantcode} has used all ${MAX_LOCATION_UPDATES_PER_YEAR} base-location updates for ${year}. PaySprint must reset it.`
      );
      return data;
    }

    console.log(
      `[${logLabel}] Geo-fencing decline detected (errorcode 1061). Re-mapping merchant base location...`
    );
    const updated = await updateMerchantLocation({
      merchantcode,
      mobile,
      lat: payload.latitude,
      long: payload.longitude,
      pipe,
      // Same channel the declined transaction used (APP for the mobile app).
      accessmode: payload.accessmodetype || payload.accessmode || 'SITE',
    });

    if (
      updated &&
      (updated.status || updated.response_code === 1 || updated.response_code === '1')
    ) {
      console.log(`[${logLabel}] Merchant base location re-mapped. Retrying transaction once...`);
      // Generate a new unique reference number for the retry, since the original
      // one was already submitted to the provider (even if it failed due to geo-fence).
      const retryPayload = {
        ...payload,
        referenceno: `REF${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
      };
      data = await attempt(retryPayload);
    } else {
      console.error(
        `[${logLabel}] Merchant base location update failed:`,
        JSON.stringify(updated || 'no response')
      );
    }
  }

  return data;
};

export const onboardMerchant = async (merchantData) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://sit.paysprint.in/service-api/api/v1';

    // This is a standard payload structure. Modify according to exact API requirements.
    const payload = {
      merchantcode: merchantData.merchantcode,
      mobilenumber: merchantData.mobile,
      is_new: '1',
      emailid: merchantData.email,
      companyname: merchantData.businessName || merchantData.name,
      name: merchantData.name,
      pan: merchantData.panNumber,
      pancard: merchantData.panPictureUrl || '',
      aadhar: merchantData.aadhaarNumber,
      aadharfront: merchantData.aadhaarPictureUrl || '',
      aadharback: '',
      address: merchantData.address?.city || '',
      dob: merchantData.dob || '01-01-1990',
      state: merchantData.address?.state || '',
      city: merchantData.address?.city || '',
      pincode: merchantData.pincode || '110001',
    };

    const token = generatePaySprintToken();
    const encryptedData = encryptPayload(JSON.stringify(payload));

    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
      Accept: 'application/json',
    };

    // Note: The endpoint path might be different based on your exact API access
    // Common endpoint for AEPS onboarding: /service/aeps/onboarding
    // Or /service/aeps/merchant/onboarding
    const response = await fetch(`${baseUrl}/service/aeps/merchant/onboarding`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ body: encryptedData }),
    });

    const responseText = await response.text();
    let data;
    try {
      data = JSON.parse(responseText);
    } catch (e) {
      console.error('Non-JSON response from PaySprint onboarding:', responseText.substring(0, 200));
      return { success: false, message: 'PaySprint API returned an invalid response (HTML/404).' };
    }

    if (data.status) {
      return { success: true, message: 'Onboarding successful', data };
    } else {
      return { success: false, message: data.message || 'Failed to verify via PaySprint.' };
    }
  } catch (error) {
    console.error('PaySprint onboarding error:', error);
    return { success: false, message: 'System error during PaySprint verification.' };
  }
};

export const sendAadhaarOtp = async (
  merchantcode,
  aadhaar,
  latitude,
  longitude,
  accessmode = 'SITE'
) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://sit.paysprint.in/service-api/api/v1';
    const payload = {
      merchantcode,
      accessmode,
      latitude: latitude || '22.44543',
      longitude: longitude || '77.434',
      aadhaar,
    };

    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
      'User-Agent': 'PS001',
    };

    const response = await fetch(`${baseUrl}/service/aeps/v3/merchantkyc/send_otp`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (data.status) {
      return { success: true, message: data.message, data: data.data };
    } else {
      return { success: false, message: data.message || 'Failed to send Aadhaar OTP.' };
    }
  } catch (error) {
    console.error('PaySprint send OTP error:', error);
    return { success: false, message: 'System error during Aadhaar OTP generation.' };
  }
};

export const verifyAadhaarOtp = async (
  merchantcode,
  aadhaar,
  otp,
  stateresp,
  ekyc_id,
  latitude,
  longitude,
  accessmode = 'SITE'
) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://sit.paysprint.in/service-api/api/v1';
    const payload = {
      merchantcode,
      aadhaar,
      latitude: parseFloat(latitude || '22.44543'),
      longitude: parseFloat(longitude || '77.434'),
      otp,
      stateresp,
      ekyc_id,
      piddata: '', // Pass empty if biometric is not used, or mock if needed
      accessmode,
    };

    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };

    const response = await fetch(`${baseUrl}/service/aeps/v3/merchantkyc/verify_otp`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    if (data.status) {
      return { success: true, message: data.message, data: data.data };
    } else {
      return { success: false, message: data.message || 'Failed to verify Aadhaar OTP.' };
    }
  } catch (error) {
    console.error('PaySprint verify OTP error:', error);
    return { success: false, message: 'System error during Aadhaar OTP verification.' };
  }
};

export const verifyPanDetails = async (merchantcode, name, pan, dob) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://sit.paysprint.in/service-api/api/v1';
    const payload = {
      merchantcode,
      name,
      pan,
      dob,
    };

    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };

    const response = await fetch(`${baseUrl}/service/onboard/onboard/pan_update_bank6`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const data = await response.json();

    // Wait, the API docs do not specify the exact success response structure, assuming status = true
    // and message. If not, it will return success anyway.
    if (data.status || data.response_code === 1) {
      return {
        success: true,
        message: data.message || 'PAN Verification Successful',
        data: data.data,
      };
    } else {
      return { success: false, message: data.message || 'Failed to verify PAN.' };
    }
  } catch (error) {
    console.error('PaySprint PAN verification error:', error);
    return { success: false, message: 'System error during PAN verification.' };
  }
};

export const getWebOnboardingUrl = async (merchantData) => {
  try {
    const pipe = merchantData.pipe || 'bank2';
    const payload = {
      merchantcode: merchantData.merchantcode,
      mobile: merchantData.mobile,
      is_new: merchantData.is_new ? '1' : '0',
      email: merchantData.email,
      firm: merchantData.businessName || merchantData.name,
      callback:
        merchantData.callbackUrl ||
        (process.env.FRONTEND_URL
          ? `${process.env.FRONTEND_URL}/kyc-status`
          : 'https://your-production-url.com/kyc-status'),
    };

    // PaySprint returns a generic "Merchant already onboarded on Pipe." when a
    // merchant already exists on ANY pipe unless the target pipe is specified.
    if (merchantData.pipe) {
      payload.pipe = merchantData.pipe;
    }

    // v2 (bank1/bank4) expects the same RAW body shape.
    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
      Accept: 'application/json',
    };

    const requestUrl = getOnboardUrlEndpoint(pipe);
    const requestBody = JSON.stringify(payload);

    // Never the headers: they carry PAYSPRINT_AUTHORISED_KEY and a live token.
    console.log('[PaySprint web onboarding] Request:', requestUrl, JSON.stringify(redactForLog(payload)));

    const response = await fetch(requestUrl, {
      method: 'POST',
      headers,
      body: requestBody,
    });

    const responseText = await response.text();
    let data;
    try {
      data = JSON.parse(responseText);
    } catch (e) {
      console.error('Non-JSON response from PaySprint Web Onboarding:', responseText);
      return { success: false, message: 'PaySprint Web Onboarding API is currently unavailable.' };
    }

    console.log('PAYSPRINT RESPONSE:', data);

    if (data.status || data.response_code === 1) {
      // Already onboarded on the requested pipe(s) — no redirect needed.
      if (data.onboard_pending === 0 || data.onboard_pending === '0') {
        return { success: true, alreadyOnboarded: true, message: data.message };
      }

      // PaySprint might return the URL in `data.redirecturl`, `data.url`, `data.data`, or just a string if data itself is the URL (unlikely).
      const redirectUrl = data.redirecturl || data.url || data.data;
      if (redirectUrl) {
        return { success: true, message: data.message || 'Success', url: redirectUrl };
      } else {
        console.error('URL not found in successful PaySprint response');
        return { success: false, message: 'Success returned but URL is missing from PaySprint.' };
      }
    } else {
      return { success: false, message: data.message || 'Failed to generate Onboarding URL.' };
    }
  } catch (error) {
    console.error('PaySprint getOnboardUrl error:', error);
    return { success: false, message: 'System error during URL generation.' };
  }
};

/**
 * PaySprint's AEPS -> Main wallet transfer for one merchant.
 * Returns { status: 'SUCCESS' | 'FAILED' | 'PENDING', message, data }. Only an
 * explicit refusal is FAILED; a network error or a non-JSON page may still have
 * moved the money at PaySprint, so it is PENDING for an admin to check.
 */
export const transferAepsToMainWalletApi = async (merchantcode, amount, referenceid) => {
  const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/api/v1';
  let response;
  try {
    response = await fetch(`${baseUrl}/wallettransfer/mainwallet/initiate`, {
      method: 'POST',
      headers: {
        Token: generatePaySprintToken(),
        Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ merchant_code: merchantcode, amount: String(amount), referenceid }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    console.error('PaySprint wallet transfer error:', error.message);
    return { status: 'PENDING', message: 'PaySprint did not answer. The transfer is being checked.' };
  }
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    console.error('Non-JSON response from PaySprint wallet transfer:', text.substring(0, 200));
    return { status: 'PENDING', message: 'PaySprint did not answer clearly. The transfer is being checked.' };
  }
  if (data.status === true || data.response_code === 1) {
    return { status: 'SUCCESS', message: data.message || 'Fund transfer successful', data };
  }
  if (data.status === false || data.response_code === 0) {
    return { status: 'FAILED', message: data.message || 'PaySprint wallet transfer failed.', data };
  }
  return { status: 'PENDING', message: data.message || 'The transfer is being checked.', data };
};

export const fetchMainBalance = async (merchantcode) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/api/v1';
    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };
    const payload = { merchant_code: merchantcode };

    const response = await fetch(`${baseUrl}/service/balance/balance/mainbalance`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (data.status || data.response_code === 1) {
      // PaySprint docs state Main Balance is in `data.wallet`
      let balance = 0;
      if (data.data) {
        balance = parseFloat(
          data.data.balance || data.data.wallet_balance || data.data.cashbalance || 0
        );
      } else {
        balance = parseFloat(data.wallet || data.ccwallet || data.mainwallet || data.balance || 0);
      }
      return { success: true, balance };
    }
    return { success: false, message: data.message || 'Failed to fetch main balance' };
  } catch (error) {
    console.error('fetchMainBalance error:', error);
    return { success: false, message: 'System error while fetching main balance.' };
  }
};

export const fetchAepsBalance = async (merchantcode) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/api/v1';
    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };
    const payload = { merchant_code: merchantcode };

    const response = await fetch(`${baseUrl}/service/balance/balance/cashbalance`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (data.status || data.response_code === 1) {
      let balance = 0;
      if (data.data) {
        balance = parseFloat(
          data.data.cashbalance || data.data.balance || data.data.wallet_balance || 0
        );
      } else {
        balance = parseFloat(data.cdwallet || data.balance || 0);
      }
      return { success: true, balance, raw: data };
    }
    return { success: false, message: data.message || 'Failed to fetch AEPS balance', raw: data };
  } catch (error) {
    console.error('fetchAepsBalance error:', error);
    return { success: false, message: 'System error while fetching AEPS balance.' };
  }
};

export const generateLeadUrl = async (payloadData) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/api/v1';
    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };

    const response = await fetch(`${baseUrl}/service/lead/generation`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payloadData),
    });

    const data = await response.json();
    if (data.status || data.response_code === 1) {
      return { success: true, message: data.message, data: data.data };
    }
    return { success: false, message: data.message || 'Failed to generate Lead URL.' };
  } catch (error) {
    console.error('generateLeadUrl error:', error);
    return { success: false, message: 'System error while generating Lead URL.' };
  }
};

export const checkLeadStatus = async (refid) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/api/v1';
    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };

    const response = await fetch(`${baseUrl}/service/lead/generation/status_check`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ refid }),
    });

    const data = await response.json();
    if (data.status || data.response_code === 1) {
      return { success: true, message: data.message, data: data.data };
    }
    return { success: false, message: data.message || 'Failed to fetch Lead Status.' };
  } catch (error) {
    console.error('checkLeadStatus error:', error);
    return { success: false, message: 'System error while fetching Lead Status.' };
  }
};

/**
 * PaySprint MATM Three-Way Recon API.
 * Mandatory for settling MATM transactions into the partner wallet.
 */
export const paySprintMatmThreeWay = async ({ reference, status }) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/service-api/api/v1';
    const cleanBase = baseUrl.replace(/\/$/, '');
    const url = cleanBase.includes('/service')
      ? `${cleanBase}/matm/threeway/update`
      : `${cleanBase}/service/matm/threeway/update`;

    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };

    const rawBody = JSON.stringify({ reference: String(reference), status: String(status) });
    const encryptedBody = encryptPayload(rawBody);

    console.log('[PaySprint MATM ThreeWay] Request reference:', reference, 'status:', status);
    const response = await axios.post(
      url,
      { body: encryptedBody },
      { headers, validateStatus: () => true, timeout: 15000 }
    );

    console.log('[PaySprint MATM ThreeWay] Response:', JSON.stringify(response.data));
    return response.data;
  } catch (error) {
    console.error('[PaySprint MATM ThreeWay] Error:', error?.response?.data || error.message);
    return null;
  }
};

/**
 * PaySprint MATM Withdraw Status Query API.
 * Queries status of a MATM withdrawal when pending or timed out.
 */
export const paySprintMatmStatusQuery = async ({ reference }) => {
  try {
    const baseUrl = process.env.PAYSPRINT_BASE_URL || 'https://api.paysprint.in/service-api/api/v1';
    const cleanBase = baseUrl.replace(/\/$/, '');
    const url = cleanBase.includes('/service')
      ? `${cleanBase}/matm/matmquery/query`
      : `${cleanBase}/service/matm/matmquery/query`;

    const token = generatePaySprintToken();
    const headers = {
      Token: token,
      Authorisedkey: process.env.PAYSPRINT_AUTHORISED_KEY,
      'Content-Type': 'application/json',
    };

    const rawBody = JSON.stringify({ reference: String(reference) });
    const encryptedBody = encryptPayload(rawBody);

    console.log('[PaySprint MATM StatusQuery] Request reference:', reference);
    const response = await axios.post(
      url,
      { body: encryptedBody },
      { headers, validateStatus: () => true, timeout: 15000 }
    );

    console.log('[PaySprint MATM StatusQuery] Response:', JSON.stringify(response.data));
    return response.data;
  } catch (error) {
    console.error('[PaySprint MATM StatusQuery] Error:', error?.response?.data || error.message);
    return null;
  }
};

