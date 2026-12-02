const tokenCache = new Map();
const REQUEST_TIMEOUT_MS = 15000;

class DarajaError extends Error {
  constructor(message, { conclusiveFailure = false, response = null } = {}) {
    super(message);
    this.name = "DarajaError";
    this.conclusiveFailure = conclusiveFailure;
    this.response = response;
  }
}

async function readJsonResponse(response) {
  const text = await response.text();
  if (!text) {
    throw new DarajaError("Daraja returned an empty response.", {
      conclusiveFailure: response.status >= 400 && response.status < 500,
    });
  }

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new DarajaError("Daraja returned an invalid response.", {
      conclusiveFailure: response.status >= 400 && response.status < 500,
    });
  }

  if (!response.ok) {
    const message = typeof body.errorMessage === "string"
      ? body.errorMessage
      : `Daraja request failed with HTTP ${response.status}.`;
    throw new DarajaError(message, {
      conclusiveFailure: response.status >= 400 && response.status < 500,
      response: body,
    });
  }

  return body;
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new DarajaError("Daraja request timed out; its outcome is unknown.");
    }
    throw new DarajaError("Daraja could not be reached; its outcome is unknown.");
  } finally {
    clearTimeout(timer);
  }
}

async function getAccessToken(config) {
  const cacheKey = `${config.environment}:${config.consumerKey}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 30000) return cached.value;

  const credentials = Buffer.from(
    `${config.consumerKey}:${config.consumerSecret}`
  ).toString("base64");
  const url = new URL("/oauth/v1/generate", config.baseUrl);
  url.searchParams.set("grant_type", "client_credentials");

  const response = await fetchWithTimeout(url, {
    headers: { Authorization: `Basic ${credentials}` },
  });
  const body = await readJsonResponse(response);
  if (typeof body.access_token !== "string" || !body.access_token) {
    throw new DarajaError("Daraja did not return an access token.", {
      conclusiveFailure: true,
    });
  }

  const expiresIn = Number(body.expires_in);
  tokenCache.set(cacheKey, {
    value: body.access_token,
    expiresAt: Date.now() + (Number.isFinite(expiresIn) ? expiresIn : 3600) * 1000,
  });
  return body.access_token;
}

async function verifyCredentials(config) {
  await getAccessToken(config);
}

function getTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}${values.month}${values.day}${values.hour}${values.minute}${values.second}`;
}

function getPassword(config, timestamp) {
  return Buffer.from(
    `${config.shortcode}${config.passkey}${timestamp}`
  ).toString("base64");
}

async function postJson(config, path, body) {
  const token = await getAccessToken(config);
  const response = await fetchWithTimeout(new URL(path, config.baseUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return readJsonResponse(response);
}

async function initiateStkPush(config, { phoneNumber, amount, accountReference, description }) {
  const timestamp = getTimestamp();
  const response = await postJson(config, "/mpesa/stkpush/v1/processrequest", {
    BusinessShortCode: config.shortcode,
    Password: getPassword(config, timestamp),
    Timestamp: timestamp,
    TransactionType: config.transactionType,
    Amount: amount,
    PartyA: phoneNumber,
    PartyB: config.shortcode,
    PhoneNumber: phoneNumber,
    CallBackURL: config.callbackUrl,
    AccountReference: accountReference,
    TransactionDesc: description,
  });

  if (String(response.ResponseCode) !== "0") {
    throw new DarajaError(
      response.ResponseDescription || "Daraja rejected the STK Push request.",
      { conclusiveFailure: true, response }
    );
  }
  if (!response.CheckoutRequestID || !response.MerchantRequestID) {
    throw new DarajaError(
      "Daraja accepted the request without returning its tracking references."
    );
  }
  return response;
}

async function queryStkPush(config, checkoutRequestId) {
  const timestamp = getTimestamp();
  return postJson(config, "/mpesa/stkpushquery/v1/query", {
    BusinessShortCode: config.shortcode,
    Password: getPassword(config, timestamp),
    Timestamp: timestamp,
    CheckoutRequestID: checkoutRequestId,
  });
}

module.exports = {
  DarajaError,
  getTimestamp,
  verifyCredentials,
  initiateStkPush,
  queryStkPush,
};
