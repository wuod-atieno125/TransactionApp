const ENVIRONMENTS = {
  sandbox: "https://sandbox.safaricom.co.ke",
  production: "https://api.safaricom.co.ke",
};

function getDarajaConfig(env = process.env) {
  const environment = String(env.DARAJA_ENVIRONMENT || "").trim().toLowerCase();
  const missing = [];
  const issues = [];

  for (const [key, envName] of [
    ["consumerKey", "DARAJA_CONSUMER_KEY"],
    ["consumerSecret", "DARAJA_CONSUMER_SECRET"],
    ["shortcode", "DARAJA_SHORTCODE"],
    ["passkey", "DARAJA_PASSKEY"],
    ["callbackUrl", "DARAJA_CALLBACK_URL"],
  ]) {
    if (!String(env[envName] || "").trim()) missing.push(envName);
  }

  if (!ENVIRONMENTS[environment]) {
    issues.push("DARAJA_ENVIRONMENT must be sandbox or production.");
  }

  let callbackUrl = null;
  if (env.DARAJA_CALLBACK_URL) {
    try {
      callbackUrl = new URL(env.DARAJA_CALLBACK_URL);
      if (callbackUrl.protocol !== "https:") {
        issues.push("DARAJA_CALLBACK_URL must use HTTPS.");
      }
      if (!callbackUrl.pathname.endsWith("/api/payments/daraja/callback")) {
        issues.push("DARAJA_CALLBACK_URL must end with /api/payments/daraja/callback.");
      }
      callbackUrl = callbackUrl.toString();
    } catch {
      issues.push("DARAJA_CALLBACK_URL must be a valid absolute URL.");
      callbackUrl = null;
    }
  }

  if (env.NODE_ENV === "production" && environment !== "production") {
    issues.push("Production deployments require DARAJA_ENVIRONMENT=production.");
  }
  if (environment === "production" && env.NODE_ENV !== "production") {
    issues.push("Production Daraja credentials are disabled outside production deployments.");
  }
  if (environment === "production" && env.DARAJA_PRODUCTION_ENABLED !== "true") {
    issues.push("DARAJA_PRODUCTION_ENABLED must be true to enable live payments.");
  }

  const transactionType = env.DARAJA_TRANSACTION_TYPE || "CustomerPayBillOnline";
  if (!["CustomerPayBillOnline", "CustomerBuyGoodsOnline"].includes(transactionType)) {
    issues.push("DARAJA_TRANSACTION_TYPE must be CustomerPayBillOnline or CustomerBuyGoodsOnline.");
  }

  const ready = missing.length === 0 && issues.length === 0;
  return {
    ready,
    environment,
    baseUrl: ENVIRONMENTS[environment] || null,
    missing,
    issues,
    callbackUrl,
    transactionType,
    shortcode: String(env.DARAJA_SHORTCODE || "").trim(),
    consumerKey: env.DARAJA_CONSUMER_KEY,
    consumerSecret: env.DARAJA_CONSUMER_SECRET,
    passkey: env.DARAJA_PASSKEY,
  };
}

function getPublicReadiness(env = process.env) {
  const config = getDarajaConfig(env);
  return {
    available: config.ready,
    environment: config.environment || null,
    missing: config.missing,
    issues: config.issues,
  };
}

module.exports = { getDarajaConfig, getPublicReadiness };
