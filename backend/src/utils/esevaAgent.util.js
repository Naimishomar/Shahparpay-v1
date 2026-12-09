import axios from 'axios';

const DEFAULT_CORE_BASE_URL = 'https://esevatech.in/api/core/main';
const DEFAULT_AGENT_BASE_URL = 'https://esevatech.in/api/agent';
const BULK_BATCH_SIZE = 300;

export const getEsevaCoreBaseUrl = () =>
  (process.env.ESEVATECH_BASE_URL || DEFAULT_CORE_BASE_URL).replace(/\/+$/, '');

export const getEsevaAgentBaseUrl = () => {
  if (process.env.ESEVATECH_AGENT_BASE_URL) {
    return process.env.ESEVATECH_AGENT_BASE_URL.replace(/\/+$/, '');
  }
  if (process.env.ESEVATECH_BASE_URL) {
    return process.env.ESEVATECH_BASE_URL.replace(/\/core\/main\/?$/, '/agent').replace(/\/+$/, '');
  }
  return DEFAULT_AGENT_BASE_URL;
};

export const getEsevaCredentials = () => {
  const partner_unique_id = process.env.ESEVATECH_PARTNER_UNIQUE_ID;
  const secret_key = process.env.ESEVATECH_SECRET_KEY;

  if (!partner_unique_id || !secret_key) {
    return {
      error:
        'eSevaTech configuration is missing on the server. Please check environment variables.',
    };
  }
  return { partner_unique_id, secret_key };
};

const defaultHttpPost = (url, data, timeout = 30000) =>
  axios.post(url, data, {
    headers: { 'Content-Type': 'application/json' },
    timeout,
    validateStatus: () => true,
  });

export const formatEsevaAgentPayload = (retailer, status = 'Approved') => {
  const mobile = String(retailer?.contactNumber || '')
    .replace(/\D/g, '')
    .slice(-10);
  const pan = String(retailer?.panNumber || '')
    .trim()
    .toUpperCase();
  const email = String(retailer?.email || '')
    .trim()
    .toLowerCase();

  return {
    agent_unique_id: String(retailer?.retailerId || '').trim(),
    agent_name: String(retailer?.name || '').trim(),
    mobile,
    email,
    pan_number: pan,
    status,
  };
};

export const isAgentNotFoundError = (result) => {
  if (!result || result.success) return false;
  const msg = String(result.message || '');
  return /agent not found|not authorized under this partner/i.test(msg);
};

/**
 * Registers or updates a single retailer in eSevaTech via POST /api/agent/upsert.php.
 * Never throws; returns `{ success, message, error_code, data }`.
 */
export const syncEsevaAgent = async (retailer, { status = 'Approved', httpPost = defaultHttpPost } = {}) => {
  const creds = getEsevaCredentials();
  if (creds.error) {
    return { success: false, message: creds.error };
  }

  const agent = formatEsevaAgentPayload(retailer, status);
  if (
    !agent.agent_unique_id ||
    !agent.agent_name ||
    !/^\d{10}$/.test(agent.mobile) ||
    !/^\S+@\S+\.\S+$/.test(agent.email) ||
    !/^[A-Z]{5}\d{4}[A-Z]$/.test(agent.pan_number)
  ) {
    return {
      success: false,
      error_code: 'VALIDATION_ERROR',
      message: 'Retailer profile must have a retailer ID, name, valid 10-digit mobile, valid email, and valid PAN for eSevaTech agent registration.',
    };
  }

  try {
    const response = await httpPost(
      `${getEsevaAgentBaseUrl()}/upsert.php`,
      {
        partner_unique_id: creds.partner_unique_id,
        secret_key: creds.secret_key,
        ...agent,
      },
      20000
    );
    const result = response?.data;
    if (!result?.success) {
      console.warn(
        `[eSeva Agent Sync] Failed for ${agent.agent_unique_id}:`,
        response?.status,
        result?.error_code || '',
        result?.message || ''
      );
      return {
        success: false,
        error_code: result?.error_code,
        message: result?.message || 'Failed to sync agent with eSevaTech',
        client_ip: result?.client_ip,
      };
    }

    console.log(
      `[eSeva Agent Sync] ${result.data?.action || 'synced'} agent ${agent.agent_unique_id} (${result.data?.internal_agent_id || 'ok'})`
    );
    return result;
  } catch (error) {
    console.error(`[eSeva Agent Sync] Error for ${agent.agent_unique_id}:`, error.message);
    return { success: false, message: error.message || 'eSevaTech agent sync failed' };
  }
};

/**
 * Bulk-syncs retailers to eSevaTech in batches of 300 via POST /api/agent/bulk-upsert.php.
 */
export const syncEsevaAgentsBulk = async (
  retailers,
  { status = 'Approved', httpPost = defaultHttpPost } = {}
) => {
  const creds = getEsevaCredentials();
  if (creds.error) {
    return { success: false, message: creds.error };
  }

  const validAgents = [];
  const skipped = [];
  for (const r of retailers || []) {
    const agent = formatEsevaAgentPayload(r, status);
    if (agent.agent_unique_id && agent.agent_name && agent.mobile.length === 10 && agent.email && /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(agent.pan_number)) {
      validAgents.push(agent);
    } else {
      skipped.push({ agent_unique_id: r?.retailerId || null, reason: 'Missing or invalid required fields' });
    }
  }

  const summary = { total: validAgents.length, created: 0, updated: 0, failed: 0, skipped: skipped.length };
  const failed = [];
  const url = `${getEsevaAgentBaseUrl()}/bulk-upsert.php`;

  for (let i = 0; i < validAgents.length; i += BULK_BATCH_SIZE) {
    const chunk = validAgents.slice(i, i + BULK_BATCH_SIZE);
    const response = await httpPost(
      url,
      {
        partner_unique_id: creds.partner_unique_id,
        secret_key: creds.secret_key,
        agents: chunk,
      },
      30000
    );
    const result = response?.data;
    if (!result?.success) {
      summary.failed += chunk.length;
      failed.push({ batchStart: i, message: result?.message || 'Bulk upsert batch failed', error_code: result?.error_code });
      continue;
    }
    summary.created += Number(result.summary?.created || 0);
    summary.updated += Number(result.summary?.updated || 0);
    summary.failed += Number(result.summary?.failed || 0);
    if (Array.isArray(result.failed) && result.failed.length) {
      failed.push(...result.failed);
    }
  }

  return { success: true, summary, failed, skipped };
};

/**
 * Calls an eSevaTech service endpoint; if eSevaTech responds with
 * "Agent not found or not authorized under this Partner", syncs the retailer
 * via /api/agent/upsert.php and retries the service call once.
 */
export const postEsevaWithAgentSync = async ({
  url,
  payload,
  retailer,
  logTag = '[eSeva]',
  httpPost = defaultHttpPost,
}) => {
  let response = await httpPost(url, payload, 30000);
  let result = response?.data;

  if (isAgentNotFoundError(result) && retailer) {
    console.log(`${logTag} Agent ${retailer.retailerId} missing on eSevaTech; syncing and retrying...`);
    const syncRes = await syncEsevaAgent(retailer, { status: 'Approved', httpPost });
    if (syncRes?.success) {
      response = await httpPost(url, payload, 30000);
      result = response?.data;
    } else if (syncRes?.message) {
      return {
        response,
        result: {
          success: false,
          message: `Agent registration on eSevaTech failed: ${syncRes.message}`,
          error_code: syncRes.error_code,
        },
      };
    }
  }

  return { response, result };
};
