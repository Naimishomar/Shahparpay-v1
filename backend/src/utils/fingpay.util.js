import axios from 'axios';
import crypto from 'crypto';
import { logIntegration, logIntegrationError, loggableResponse } from './integrationLogger.js';

const getConfig = () => {
  const secretKey = process.env.FINGPAY_SECRET_KEY;
  const publicKey = process.env.FINGPAY_PUBLIC_KEY?.replace(/\\n/g, '\n');
  const superMerchantId = process.env.FINGPAY_SUPER_MERCHANT_ID;
  const superMerchantLoginId = process.env.FINGPAY_SUPER_MERCHANT_LOGIN_ID;
  const superMerchantPassword = process.env.FINGPAY_SUPER_MERCHANT_PASSWORD;
  if (!secretKey || !publicKey || !superMerchantId || !superMerchantLoginId || !superMerchantPassword) {
    throw new Error('Fingpay server credentials are not configured');
  }
  return { secretKey, publicKey, superMerchantId, superMerchantLoginId, superMerchantPassword };
};

export const fingpayTimestamp = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}:${get('second')}`;
};

export const fingpayHash = (plain, secretKey, separator = '', timestamp = '') =>
  crypto.createHash('sha256').update(`${plain}${separator}${secretKey}${timestamp}`, 'utf8').digest('base64');

const encryptWithSessionKey = (plain, sessionKey, iv = null) => {
  const algo = iv ? 'aes-128-cbc' : 'aes-128-ecb';
  const cipher = crypto.createCipheriv(algo, sessionKey, iv);
  return Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]).toString('base64');
};

export const fingpayRequestParts = (payload, config = getConfig(), {
  rsaOaepMd5 = false, timestamp = '', hashSeparator = '', includeTimestampInHash = true, iv = null, plainHashOnly = false,
} = {}) => {
  const plain = JSON.stringify(payload);
  const sessionKey = crypto.randomBytes(16);
  return {
    body: encryptWithSessionKey(plain, sessionKey, iv),
    eskey: crypto.publicEncrypt(
      {
        key: config.publicKey,
        padding: rsaOaepMd5 ? crypto.constants.RSA_PKCS1_OAEP_PADDING : crypto.constants.RSA_PKCS1_PADDING,
        ...(rsaOaepMd5 ? { oaepHash: 'md5' } : {}),
      },
      sessionKey
    ).toString('base64'),
    hash: plainHashOnly
      ? fingpayHash(plain, '', '', '')
      : fingpayHash(plain, config.secretKey, hashSeparator, includeTimestampInHash ? timestamp : ''),
  };
};

const baseFor = (path) =>
  path.startsWith('/fpekyc/')
    ? process.env.FINGPAY_EKYC_BASE_URL || 'https://fpekyc.tapits.in'
    : process.env.FINGPAY_API_BASE_URL || 'https://fingpayap.tapits.in';

/** Direct Fingpay POST with sanitized request and response diagnostics. */
export const fingpayPost = async (path, payload, { timeout = 60000, encrypt = true, headers: extraHeaders = {}, rsaOaepMd5 = false, iv = null, contentType = 'application/json', plainHashOnly = false } = {}) => {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  let url = '';
  let requestHeaders = {};
  try {
    const config = getConfig();
    const timestamp = fingpayTimestamp();
    const headers = { trnTimestamp: timestamp, 'Content-Type': contentType, Accept: 'application/json', ...extraHeaders };
    let body = payload;
    if (encrypt) {
      const isUpi = path.includes('/upicw/');
      Object.assign(headers, fingpayRequestParts(payload, config, {
        rsaOaepMd5, timestamp, iv, plainHashOnly,
        hashSeparator: isUpi ? '@' : process.env.FINGPAY_HASH_SEPARATOR || '',
        includeTimestampInHash: !isUpi,
      }));
      body = headers.body;
      delete headers.body;
    } else {
      const isUpi = path.includes('/upicw/');
      headers.hash = fingpayHash(JSON.stringify(payload), config.secretKey,
        isUpi ? '@' : process.env.FINGPAY_HASH_SEPARATOR || '', isUpi ? '' : timestamp);
    }
    if (path.includes('/upicw/')) headers.superMerchantId = config.superMerchantId;
    url = `${baseFor(path)}${path}`;
    requestHeaders = headers;
    logIntegration('provider_request', {
      requestId, provider: 'fingpay', method: 'POST', path, url, encrypted: encrypt,
      request: loggableResponse(payload),
      requestHeaders: loggableResponse(headers),
      wireBody: encrypt ? '[encrypted body omitted]' : loggableResponse(body),
    });
    const response = await axios.post(url, body, {
      headers,
      timeout,
      validateStatus: () => true,
    });
    logIntegration('provider_response', {
      requestId, provider: 'fingpay', method: 'POST', path, url, httpStatus: response.status,
      providerStatus: response.data?.apiStatusCode ?? response.data?.responseCode ?? response.data?.statusCode ?? response.data?.status,
      durationMs: Date.now() - startedAt,
      providerMessage: response.data?.apiStatusMessage ?? response.data?.responseMessage ?? response.data?.data?.apiStatusMessage ?? response.data?.data?.responseMessage ?? response.data?.data?.remarks ?? response.data?.data?.message ?? response.data?.message ?? response.data?.error ?? response.data?.detail ?? null,
      response: loggableResponse(response.data),
    });
    if (response.data && typeof response.data === 'object' && !Array.isArray(response.data)) {
      return { ...response.data, httpStatus: response.status };
    }
    return response.data;
  } catch (error) {
    logIntegrationError('provider_request_error', error, {
      requestId, provider: 'fingpay', method: 'POST', path, url, durationMs: Date.now() - startedAt,
      request: loggableResponse(payload), requestHeaders: loggableResponse(requestHeaders),
    });
    throw error;
  }
};

/** Public Fingpay master-data GET endpoints (company types, bank/IIN lists). */
export const fingpayGet = async (path, { timeout = 30000, headers: extraHeaders = {} } = {}) => {
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  const url = `${baseFor(path)}${path}`;
  const requestHeaders = { Accept: 'application/json', ...extraHeaders };
  try {
    logIntegration('provider_request', {
      requestId, provider: 'fingpay', method: 'GET', path, url,
      requestHeaders: loggableResponse(requestHeaders),
    });
    const response = await axios.get(url, {
      headers: requestHeaders,
      timeout,
      validateStatus: () => true,
    });
    logIntegration('provider_response', {
      requestId, provider: 'fingpay', method: 'GET', path, url, httpStatus: response.status,
      providerStatus: response.data?.apiStatusCode ?? response.data?.responseCode,
      durationMs: Date.now() - startedAt,
      providerMessage: response.data?.apiStatusMessage ?? response.data?.responseMessage ?? null,
      response: loggableResponse(response.data),
    });
    return response.data;
  } catch (error) {
    logIntegrationError('provider_request_error', error, {
      requestId, provider: 'fingpay', method: 'GET', path, url, durationMs: Date.now() - startedAt,
      requestHeaders: loggableResponse(requestHeaders),
    });
    throw error;
  }
};

export const fingpayConfig = () => {
  const { superMerchantId, superMerchantLoginId, superMerchantPassword } = getConfig();
  return { superMerchantId, superMerchantLoginId, superMerchantPassword };
};

/** Mandatory Fingpay reconciliation report. */
export const fingpayThreeWayRecon = async (transactions) => {
  const config = getConfig();
  const body = JSON.stringify(transactions);
  const timestamp = fingpayTimestamp();
  const url = process.env.FINGPAY_THREEWAY_URL ||
    'https://fingpayap.tapits.in/fpcollectservice/api/threeway/aggregators';
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  const requestHeaders = {
    'Content-Type': 'application/json', txnDate: timestamp,
    superMerchantLoginId: config.superMerchantLoginId,
    superMerchantId: config.superMerchantId,
    hash: crypto.createHash('sha256')
      .update(`${body}${config.superMerchantLoginId}${config.secretKey}`, 'utf8')
      .digest('base64'),
  };
  try {
    logIntegration('provider_request', {
      requestId, provider: 'fingpay', method: 'POST', path: 'threeway/recon', url, encrypted: false,
      request: loggableResponse(transactions), requestHeaders: loggableResponse(requestHeaders),
    });
    const response = await axios.post(url, body, {
      headers: requestHeaders,
      timeout: 60000,
      validateStatus: () => true,
    });
    logIntegration('provider_response', {
      requestId, provider: 'fingpay', method: 'POST', path: 'threeway/recon', url, httpStatus: response.status,
      providerStatus: response.data?.apiStatusCode ?? response.data?.responseCode,
      durationMs: Date.now() - startedAt,
      providerMessage: response.data?.apiStatusMessage ?? response.data?.responseMessage ?? null,
      response: loggableResponse(response.data),
    });
    return response.data;
  } catch (error) {
    logIntegrationError('provider_request_error', error, {
      requestId, provider: 'fingpay', method: 'POST', path: 'threeway/recon', url, durationMs: Date.now() - startedAt,
      request: loggableResponse(transactions), requestHeaders: loggableResponse(requestHeaders),
    });
    throw error;
  }
};

export const fingpayUpiThreeWayRecon = async (transaction) => {
  const config = getConfig();
  const body = JSON.stringify(transaction);
  const timestamp = fingpayTimestamp();
  const url = process.env.FINGPAY_UPICW_THREEWAY_URL ||
    'https://fpservices.tapits.in/fpcollectservice/api/threeway/v1/partner/upicw';
  const startedAt = Date.now();
  const requestId = crypto.randomUUID();
  const requestHeaders = {
      'Content-Type': 'application/json', txnDate: timestamp,
      superMerchantId: config.superMerchantId,
      hash: fingpayHash(body, config.secretKey, '@'),
  };
  try {
    logIntegration('provider_request', {
      requestId, provider: 'fingpay', method: 'POST', path: 'upicw/threeway', url, encrypted: false,
      request: loggableResponse(transaction), requestHeaders: loggableResponse(requestHeaders),
    });
    const response = await axios.post(url, body, {
      headers: requestHeaders,
      timeout: 60000, validateStatus: () => true,
    });
    logIntegration('provider_response', {
      requestId, provider: 'fingpay', method: 'POST', path: 'upicw/threeway', url, httpStatus: response.status,
      providerStatus: response.data?.statusCode ?? response.data?.responseCode,
      durationMs: Date.now() - startedAt, providerMessage: response.data?.message ?? null,
      response: loggableResponse(response.data),
    });
    return response.data;
  } catch (error) {
    logIntegrationError('provider_request_error', error, {
      requestId, provider: 'fingpay', method: 'POST', path: 'upicw/threeway', url, durationMs: Date.now() - startedAt,
      request: loggableResponse(transaction), requestHeaders: loggableResponse(requestHeaders),
    });
    throw error;
  }
};

export const fingpaySucceeded = (data) => {
  if (data?.apiStatus === true || data?.status === true) return true;
  const code = String(data?.apiStatusCode ?? data?.responseCode ?? data?.statusCode ?? '').trim();
  return code === '00' || code === '10000';
};

export const fingpayMessage = (data, fallback = 'Fingpay could not complete the request.') => {
  const nested = data?.data && typeof data.data === 'object' ? data.data : {};
  const msg = String(data?.apiStatusMessage || data?.responseMessage || nested.apiStatusMessage || nested.responseMessage || nested.message || data?.message || '').trim();
  const remarks = String(data?.data?.remarks || '').trim();
  if (msg) return remarks && !msg.toLowerCase().includes(remarks.toLowerCase()) ? `${msg} — ${remarks}` : msg;
  const httpStatus = Number(data?.httpStatus ?? data?.status);
  const providerError = typeof data?.error === 'string' ? data.error.trim() : '';
  if (httpStatus >= 400 && providerError) return `Fingpay returned HTTP ${httpStatus}: ${providerError}. No more specific reason was provided.`;
  if (httpStatus >= 400) return `Fingpay returned HTTP ${httpStatus} without an error message.`;
  return fallback;
};
