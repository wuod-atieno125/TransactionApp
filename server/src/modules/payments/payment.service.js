const crypto = require("crypto");
const { getClient, query } = require("../../config/database");
const { normalizeKenyanMobilePhone } = require("../../shared/utilities/phoneNumber");
const darajaClient = require("./darajaClient");
const { getDarajaConfig, getPublicReadiness } = require("./darajaConfig");

const MEMBER_ROLES = ["member", "chairperson", "secretary", "treasurer"];
const FUND_TYPES = new Set(["welfare", "shares", "emergency"]);
const WELFARE_LOCK_ID = 284731;
const SHARES_LOCK_ID = 284732;
const EMERGENCY_LOCK_ID = 284734;

function createError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function validateUuid(value, field) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || "")) {
    throw createError(`${field} must be a valid ID.`);
  }
}

function validateIntegerAmount(value, field = "Amount") {
  const amount = String(value ?? "").trim();
  if (!/^\d{1,10}(?:\.00)?$/.test(amount) || Number(amount) <= 0) {
    throw createError(`${field} must be a positive whole amount in KSh.`);
  }
  return Number(amount).toFixed(2);
}

function validateText(value, field, minLength, maxLength) {
  if (typeof value !== "string" ||
      value.trim().length < minLength ||
      value.trim().length > maxLength) {
    throw createError(`${field} must be between ${minLength} and ${maxLength} characters.`);
  }
  return value.trim();
}

function normalizeReference(value) {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function normalizeObligationKey(value) {
  const key = typeof value === "string" ? value.trim() : "";
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{1,119}$/.test(key)) {
    throw createError("Provide a stable obligation reference of 2 to 120 letters, numbers, or . _ : / - characters.");
  }
  return key;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${stableJson(value[key])}`
    ).join(",")}}`;
  }
  return JSON.stringify(value);
}

function metadataItems(callback) {
  const items = callback?.CallbackMetadata?.Item;
  if (!Array.isArray(items)) return null;
  return Object.fromEntries(items.map((item) => [item.Name, item.Value]));
}

function parseTransactionDate(value) {
  const text = String(value ?? "");
  if (!/^\d{14}$/.test(text)) return null;
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(4, 6));
  const day = Number(text.slice(6, 8));
  const hour = Number(text.slice(8, 10));
  const minute = Number(text.slice(10, 12));
  const second = Number(text.slice(12, 14));
  if (month < 1 || month > 12 || day < 1 || day > 31 ||
      hour > 23 || minute > 59 || second > 59) return null;
  const localDate = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (localDate.getUTCMonth() !== month - 1 || localDate.getUTCDate() !== day) return null;
  return new Date(localDate.getTime() - 3 * 60 * 60 * 1000).toISOString();
}

function parseInvestigationDate(value) {
  const text = typeof value === "string" ? value.trim() : "";
  const localMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(text);
  if (localMatch) {
    const [, yearText, monthText, dayText, hourText, minuteText, secondText = "0"] = localMatch;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const hour = Number(hourText);
    const minute = Number(minuteText);
    const second = Number(secondText);
    const localDate = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (localDate.getUTCFullYear() !== year ||
        localDate.getUTCMonth() !== month - 1 ||
        localDate.getUTCDate() !== day ||
        localDate.getUTCHours() !== hour ||
        localDate.getUTCMinutes() !== minute ||
        localDate.getUTCSeconds() !== second) {
      return null;
    }
    return new Date(localDate.getTime() - 3 * 60 * 60 * 1000).toISOString();
  }
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function asPublicRequest(row) {
  if (!row) return null;
  return {
    id: row.id,
    obligation_id: row.obligation_id,
    member_user_id: row.member_user_id,
    member_name: row.member_name,
    fund_type: row.fund_type,
    fund_key: row.fund_key,
    obligation_key: row.obligation_key,
    purpose: row.purpose,
    obligation_status: row.obligation_status,
    target_amount: row.target_amount,
    collected_amount: row.collected_amount,
    due_amount: row.due_amount,
    attempt: row.attempt,
    amount_requested: row.amount_requested,
    phone_number: row.phone_number,
    checkout_request_id: row.checkout_request_id,
    request_status: row.request_status,
    verification_status: row.verification_status,
    allocation_status: row.allocation_status,
    posting_status: row.posting_status,
    actual_amount: row.actual_amount,
    mpesa_reference: row.mpesa_reference,
    result_description: row.result_description,
    requested_at: row.requested_at,
    verified_at: row.verified_at,
    posted_at: row.posted_at,
  };
}

async function rollback(client) {
  try {
    await client.query("ROLLBACK");
  } catch (error) {
    console.error("Payment transaction rollback failed:", error);
  }
}

async function createException(client, {
  requestId = null,
  fundType,
  fundKey,
  memberUserId = null,
  type,
  reference = null,
  details = {},
}) {
  await client.query(
    `INSERT INTO payment_reconciliation_exceptions (
       stk_request_id, fund_type, fund_key, member_user_id,
       exception_type, normalized_mpesa_reference, details
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     ON CONFLICT (stk_request_id, exception_type)
       WHERE status = 'open' AND stk_request_id IS NOT NULL
     DO NOTHING`,
    [requestId, fundType, fundKey, memberUserId, type, reference, JSON.stringify(details)]
  );
}

async function getRequest(client, requestId, { lock = false } = {}) {
  const result = await client.query(
    `SELECT r.*, o.member_user_id, o.fund_type, o.fund_key,
            o.obligation_key, o.purpose, o.target_amount, o.collected_amount,
            o.status AS obligation_status,
            GREATEST(o.target_amount - o.collected_amount, 0)::numeric(12,2) AS due_amount,
            member.full_name AS member_name
     FROM daraja_stk_requests r
     JOIN daraja_payment_obligations o ON o.id = r.obligation_id
     JOIN users member ON member.id = o.member_user_id
     WHERE r.id = $1
     ${lock ? "FOR UPDATE OF r, o" : ""}`,
    [requestId]
  );
  return result.rows[0] || null;
}

async function postVerifiedPayment(client, request, { reviewedBy = null } = {}) {
  const locked = await getRequest(client, request.id, { lock: true });
  if (!locked) throw createError("Payment request was not found.", 404);
  if (locked.posting_status === "posted") {
    return { posted: true, alreadyPosted: true, fundRecordId: null };
  }
  if (locked.verification_status !== "verified" ||
      !locked.actual_amount ||
      !locked.mpesa_reference ||
      !locked.transaction_at) {
    throw createError("Payment details are not fully verified.", 409);
  }

  const memberResult = await client.query(
    `SELECT id, full_name
     FROM users
     WHERE id = $1 AND deleted_at IS NULL
       AND LOWER(TRIM(role)) = ANY($2)`,
    [locked.member_user_id, MEMBER_ROLES]
  );
  if (!memberResult.rowCount) {
    await client.query(
      `UPDATE daraja_stk_requests
       SET allocation_status = 'exception', updated_at = NOW()
       WHERE id = $1`,
      [locked.id]
    );
    await client.query(
      `UPDATE daraja_payment_obligations
       SET status = 'exception', updated_at = NOW()
       WHERE id = $1`,
      [locked.obligation_id]
    );
    await createException(client, {
      requestId: locked.id,
      fundType: locked.fund_type,
      fundKey: locked.fund_key,
      memberUserId: locked.member_user_id,
      type: "member_conflict",
      reference: locked.normalized_mpesa_reference,
      details: { message: "The intended member account is unavailable." },
    });
    return { posted: false, exception: true };
  }

  const member = memberResult.rows[0];
  let fundRecordId;

  if (locked.fund_type === "welfare") {
    await client.query("SELECT pg_advisory_xact_lock($1)", [WELFARE_LOCK_ID]);
    const transaction = await client.query(
      `INSERT INTO welfare_transactions (
         member_user_id, entered_member_name, amount, paid_at,
         mpesa_reference, normalized_mpesa_reference, status, notes,
         created_by, updated_by, payment_method, payment_origin,
         daraja_stk_request_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8, $8,
               'mpesa', 'daraja', $9)
       RETURNING id`,
      [
        member.id, member.full_name, locked.actual_amount, locked.transaction_at,
        locked.mpesa_reference, locked.normalized_mpesa_reference,
        `Daraja STK payment for ${locked.purpose}`, locked.created_by, locked.id,
      ]
    );
    if (!transaction.rowCount) {
      await client.query(
        `UPDATE daraja_stk_requests
         SET allocation_status = 'exception', updated_at = NOW()
         WHERE id = $1`,
        [locked.id]
      );
      await client.query(
        `UPDATE daraja_payment_obligations
         SET status = 'exception', updated_at = NOW()
         WHERE id = $1`,
        [locked.obligation_id]
      );
      return { posted: false, exception: true };
    }

    fundRecordId = transaction.rows[0].id;
    const balance = await client.query(
      `SELECT COALESCE(SUM(
         CASE WHEN entry_type = 'deposit' THEN amount ELSE -amount END
       ), 0)::numeric(12,2) AS balance
       FROM welfare_ledger_entries
       WHERE member_user_id = $1`,
      [member.id]
    );
    const before = Number(balance.rows[0].balance);
    const after = (before + Number(locked.actual_amount)).toFixed(2);
    await client.query(
      `INSERT INTO welfare_ledger_entries (
         member_user_id, entry_type, amount, balance_before, balance_after,
         recorded_by, description, source_payment_reference,
         source_transaction_id, payment_method, payment_origin,
         daraja_stk_request_id
       )
       VALUES ($1, 'deposit', $2, $3, $4, $5, $6, $7, $8,
               'mpesa', 'daraja', $9)`,
      [
        member.id, locked.actual_amount, before.toFixed(2), after,
        locked.created_by, `Verified Daraja contribution for ${locked.purpose}`,
        locked.mpesa_reference, fundRecordId, locked.id,
      ]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       VALUES ($1, 'welfare_contribution_recorded', 'Welfare contribution recorded', $2)`,
      [
        member.id,
        `A verified M-Pesa contribution of KSh ${Number(locked.actual_amount).toFixed(2)} was recorded.`,
      ]
    );
  } else if (locked.fund_type === "shares") {
    await client.query("SELECT pg_advisory_xact_lock($1)", [SHARES_LOCK_ID]);
    const balance = await client.query(
      `SELECT COALESCE(SUM(
         CASE WHEN entry_type = 'deposit' THEN amount ELSE -amount END
       ), 0)::numeric(12,2) AS balance
       FROM shares_ledger_entries
       WHERE member_user_id = $1`,
      [member.id]
    );
    const before = Number(balance.rows[0].balance);
    const after = (before + Number(locked.actual_amount)).toFixed(2);
    const internalReference = `STK-${locked.id}`;
    const entry = await client.query(
      `INSERT INTO shares_ledger_entries (
         member_user_id, entry_type, amount, balance_before, balance_after,
         reference, payment_method, recorded_by, notes, mpesa_reference,
         payment_origin, daraja_stk_request_id
       )
       VALUES ($1, 'deposit', $2, $3, $4, $5, 'mpesa', $6, $7, $8,
               'daraja', $9)
       RETURNING id`,
      [
        member.id, locked.actual_amount, before.toFixed(2), after,
        internalReference, locked.created_by,
        `Verified Daraja payment for ${locked.purpose}`,
        locked.mpesa_reference, locked.id,
      ]
    );
    if (!entry.rowCount) {
      await client.query(
        `UPDATE daraja_stk_requests
         SET allocation_status = 'exception', updated_at = NOW()
         WHERE id = $1`,
        [locked.id]
      );
      await client.query(
        `UPDATE daraja_payment_obligations
         SET status = 'exception', updated_at = NOW()
         WHERE id = $1`,
        [locked.obligation_id]
      );
      return { posted: false, exception: true };
    }
    fundRecordId = entry.rows[0].id;
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       VALUES ($1, 'shares_deposit_recorded', 'Shares deposit recorded', $2),
              ($1, 'shares_balance_changed', 'Shares balance updated', $3)`,
      [
        member.id,
        `A verified M-Pesa shares deposit of KSh ${Number(locked.actual_amount).toFixed(2)} was recorded. Reference: ${internalReference}.`,
        `Your shares balance is now KSh ${after}.`,
      ]
    );
  } else if (locked.fund_type === "emergency") {
    await client.query("SELECT pg_advisory_xact_lock($1)", [EMERGENCY_LOCK_ID]);
    const campaignResult = await client.query(
      `SELECT id, title, required_amount, status
       FROM emergency_campaigns
       WHERE id::text = $1
       FOR UPDATE`,
      [locked.fund_key]
    );
    if (!campaignResult.rowCount || campaignResult.rows[0].status !== "active") {
      await client.query(
        `UPDATE daraja_stk_requests
         SET allocation_status = 'exception', updated_at = NOW()
         WHERE id = $1`,
        [locked.id]
      );
      await client.query(
        `UPDATE daraja_payment_obligations
         SET status = 'exception', updated_at = NOW()
         WHERE id = $1`,
        [locked.obligation_id]
      );
      await createException(client, {
        requestId: locked.id,
        fundType: locked.fund_type,
        fundKey: locked.fund_key,
        memberUserId: member.id,
        type: "fund_unavailable",
        reference: locked.normalized_mpesa_reference,
        details: { message: "The intended emergency campaign is no longer active." },
      });
      return { posted: false, exception: true };
    }
    const campaign = campaignResult.rows[0];
    const payment = await client.query(
      `INSERT INTO emergency_contributions (
         campaign_id, member_user_id, amount, required_amount_at_time,
         payment_method, mpesa_reference, recorded_by, notes,
         payment_origin, daraja_stk_request_id
       )
       VALUES ($1, $2, $3, $4, 'mpesa', $5, $6, $7, 'daraja', $8)
       RETURNING id`,
      [
        campaign.id, member.id, locked.actual_amount,
        campaign.required_amount, locked.mpesa_reference,
        locked.created_by, `Verified Daraja payment for ${campaign.title}`,
        locked.id,
      ]
    );
    if (!payment.rowCount) {
      await client.query(
        `UPDATE daraja_stk_requests
         SET allocation_status = 'exception', updated_at = NOW()
         WHERE id = $1`,
        [locked.id]
      );
      await client.query(
        `UPDATE daraja_payment_obligations
         SET status = 'exception', updated_at = NOW()
         WHERE id = $1`,
        [locked.obligation_id]
      );
      return { posted: false, exception: true };
    }
    fundRecordId = payment.rows[0].id;
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       VALUES ($1, 'emergency_payment_recorded', 'Emergency contribution recorded', $2)`,
      [
        member.id,
        `A verified M-Pesa contribution of KSh ${Number(locked.actual_amount).toFixed(2)} was recorded for ${campaign.title}.`,
      ]
    );
  }

  await client.query(
    `UPDATE daraja_stk_requests
     SET allocation_status = 'allocated', posting_status = 'posted',
         request_status = 'succeeded', updated_at = NOW(), posted_at = NOW()
     WHERE id = $1`,
    [locked.id]
  );
  const obligationUpdate = await client.query(
    `UPDATE daraja_payment_obligations
     SET collected_amount = collected_amount + $1,
         status = CASE
           WHEN collected_amount + $1 >= target_amount THEN 'paid'
           WHEN collected_amount + $1 > 0 THEN 'partial'
           ELSE 'open'
         END,
         updated_at = NOW()
     WHERE id = $2
     RETURNING collected_amount, target_amount`,
    [locked.actual_amount, locked.obligation_id]
  );
  await client.query(
    `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, new_values)
     VALUES ($1, 'daraja_payment_posted', 'daraja_stk_request', $2, $3::jsonb)`,
    [
      reviewedBy || locked.created_by,
      locked.id,
      JSON.stringify({
        fund_type: locked.fund_type,
        fund_key: locked.fund_key,
        member_user_id: member.id,
        amount: locked.actual_amount,
        mpesa_reference: locked.mpesa_reference,
        fund_record_id: fundRecordId,
        collected_amount: obligationUpdate.rows[0].collected_amount,
        target_amount: obligationUpdate.rows[0].target_amount,
      }),
    ]
  );
  await client.query(
    `UPDATE payment_reconciliation_exceptions
     SET status = 'resolved',
         resolution_note = 'Payment was verified and posted to its intended fund.',
         resolved_by = $1,
         resolved_at = NOW()
     WHERE stk_request_id = $2
       AND status = 'open'
       AND exception_type IN (
         'initiation_outcome_unknown',
         'status_query_unavailable',
         'status_unresolved',
         'callback_missing_success_verified'
       )`,
    [reviewedBy, locked.id]
  );
  return { posted: true, fundRecordId };
}

async function recordVerificationException(client, request, type, details, verificationStatus = "conflict") {
  await client.query(
    `UPDATE daraja_stk_requests
     SET allocation_status = 'exception',
         verification_status = CASE
           WHEN verification_status = 'verified' THEN 'verified'
           ELSE $2
         END,
         updated_at = NOW()
     WHERE id = $1`,
    [request.id, verificationStatus]
  );
  await client.query(
    `UPDATE daraja_payment_obligations
     SET status = 'exception', updated_at = NOW()
     WHERE id = $1`,
    [request.obligation_id]
  );
  await createException(client, {
    requestId: request.id,
    fundType: request.fund_type,
    fundKey: request.fund_key,
    memberUserId: request.member_user_id,
    type,
    reference: request.normalized_mpesa_reference,
    details,
  });
}

function isInconclusiveResult(code, description) {
  const normalizedCode = String(code ?? "");
  const text = String(description || "").toLowerCase();
  return ["1037", "4999"].includes(normalizedCode) ||
    /timeout|timed out|pending|in progress|being processed|not found|unknown/.test(text);
}

async function setFailedRequest(requestId, resultCode, description, callbackEventId = null) {
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const request = await getRequest(client, requestId, { lock: true });
    if (!request) throw createError("Payment request was not found.", 404);
    if (request.posting_status === "posted") {
      await client.query("COMMIT");
      return;
    }
    await client.query(
      `UPDATE daraja_stk_requests
       SET request_status = $1, verification_status = 'failed',
           allocation_status = 'pending', posting_status = 'not_posted',
           result_code = $2, result_description = $3, verified_at = NOW(),
           updated_at = NOW()
       WHERE id = $4`,
      [
        String(resultCode) === "1032" ? "cancelled" : "failed",
        String(resultCode), description, requestId,
      ]
    );
    await client.query(
      `UPDATE daraja_payment_obligations
       SET status = CASE WHEN collected_amount > 0 THEN 'partial' ELSE 'open' END,
           updated_at = NOW()
       WHERE id = $1`,
      [request.obligation_id]
    );
    if (callbackEventId) {
      await client.query(
        `UPDATE daraja_callback_events
         SET status = 'processed', result_note = $2, processed_at = NOW()
         WHERE id = $1`,
        [callbackEventId, description]
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }
}

async function verifyPaymentDetails(requestId, evidence, {
  eventId = null,
  verifiedBy = null,
  queryResponse,
} = {}) {
  const callback = evidence.callback;
  const amount = Number(evidence.amount);
  const reference = typeof evidence.reference === "string" ? evidence.reference.trim() : "";
  const normalizedReference = normalizeReference(reference);
  const phoneNumber = normalizeKenyanMobilePhone(String(evidence.phoneNumber ?? ""));
  const transactionAt = parseTransactionDate(evidence.transactionDate) ||
    parseInvestigationDate(evidence.transactionAt);
  const resultCode = String(queryResponse?.ResultCode ?? "");

  if (String(queryResponse?.ResponseCode) !== "0" || resultCode !== "0") {
    throw createError("Daraja has not confirmed this payment as successful.", 409);
  }

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const request = await getRequest(client, requestId, { lock: true });
    if (!request) throw createError("Payment request was not found.", 404);
    if (request.posting_status === "posted") {
      await client.query("COMMIT");
      return { posted: true, alreadyPosted: true };
    }
    if (["failed", "cancelled"].includes(request.request_status) &&
        request.verification_status === "failed") {
      await recordVerificationException(client, request, "late_success_after_resolution", {
        message: "A success result arrived after an unsuccessful resolution; manual investigation is required.",
      });
      if (eventId) {
        await client.query(
          `UPDATE daraja_callback_events
           SET status = 'quarantined',
               result_note = 'Late success after unsuccessful resolution.',
               processed_at = NOW()
           WHERE id = $1`,
          [eventId]
        );
      }
      await client.query("COMMIT");
      return { posted: false, exception: true };
    }

    if (callback &&
        (callback.CheckoutRequestID !== request.checkout_request_id ||
         callback.MerchantRequestID !== request.merchant_request_id)) {
      await recordVerificationException(client, request, "callback_conflict", {
        message: "Callback identifiers do not match the stored request.",
      });
      if (eventId) {
        await client.query(
          `UPDATE daraja_callback_events
           SET status = 'quarantined', result_note = $2, processed_at = NOW()
           WHERE id = $1`,
          [eventId, "Callback request identifiers did not match."]
        );
      }
      await client.query("COMMIT");
      return { posted: false, exception: true };
    }

    if (!Number.isSafeInteger(amount) || amount <= 0 ||
        !normalizedReference || normalizedReference.length > 100 ||
        phoneNumber.length !== 12 || !transactionAt) {
      await recordVerificationException(client, request, "callback_conflict", {
        message: "Verified payment evidence is incomplete or invalid.",
      });
      if (eventId) {
        await client.query(
          `UPDATE daraja_callback_events
           SET status = 'quarantined', result_note = $2, processed_at = NOW()
           WHERE id = $1`,
          [eventId, "Verified payment evidence was incomplete or invalid."]
        );
      }
      await client.query("COMMIT");
      return { posted: false, exception: true };
    }

    if (phoneNumber !== request.phone_number) {
      await recordVerificationException(client, request, "callback_conflict", {
        message: "The verified payer phone does not match the requested member phone.",
      });
      if (eventId) {
        await client.query(
          `UPDATE daraja_callback_events
           SET status = 'quarantined', result_note = $2, processed_at = NOW()
           WHERE id = $1`,
          [eventId, "Payer phone did not match the request."]
        );
      }
      await client.query("COMMIT");
      return { posted: false, exception: true };
    }

    await client.query(
      `UPDATE daraja_stk_requests
       SET request_status = 'succeeded', verification_status = 'verified',
           allocation_status = 'ready', posting_status = 'pending',
           actual_amount = $1, mpesa_reference = $2,
           normalized_mpesa_reference = $3, verified_phone_number = $4,
           transaction_at = $5, result_code = $6,
           result_description = $7, verified_at = NOW(),
           verified_by = $8, verification_evidence = $9::jsonb,
           updated_at = NOW()
       WHERE id = $10`,
      [
        amount.toFixed(2), reference, normalizedReference, phoneNumber,
        transactionAt, resultCode,
        String(queryResponse?.ResultDesc || queryResponse?.ResponseDescription || "Payment verified."),
        verifiedBy,
        JSON.stringify({
          source: callback ? "daraja_callback_and_query" : "treasurer_investigation",
          query: queryResponse,
        }),
        requestId,
      ]
    );

    await client.query(
      `UPDATE daraja_payment_obligations
       SET status = 'pending', updated_at = NOW()
       WHERE id = $1`,
      [request.obligation_id]
    );

    if (eventId) {
      await client.query(
        `UPDATE daraja_callback_events
         SET status = 'processed', result_note = 'Payment verified by Daraja status query.',
             processed_at = NOW()
         WHERE id = $1`,
        [eventId]
      );
    }

    const verifiedRequest = await getRequest(client, requestId);
    if (amount !== Number(request.amount_requested)) {
      await recordVerificationException(client, verifiedRequest, "amount_mismatch", {
        requested_amount: request.amount_requested,
        actual_amount: amount.toFixed(2),
        action_required: "Treasurer review before posting.",
      });
      await client.query("COMMIT");
      return { posted: false, exception: true, amountMismatch: true };
    }

    const posting = await postVerifiedPayment(client, verifiedRequest);
    await client.query("COMMIT");
    return posting;
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }
}

async function initiate({ actor, body }) {
  const config = getDarajaConfig();
  if (!config.ready) {
    throw createError("STK Push is unavailable. Manual Till recording and reconciliation remain available.", 503);
  }
  const role = String(actor.role || "").toLowerCase();
  if (!["member", "treasurer"].includes(role)) {
    throw createError("Only members and the Treasurer may initiate STK Push.", 403);
  }

  const fundType = String(body?.fundType || "").trim().toLowerCase();
  if (!FUND_TYPES.has(fundType)) throw createError("Select a supported payment fund.");
  const fundKey = fundType === "welfare"
    ? "welfare"
    : fundType === "shares"
      ? "shares"
      : String(body?.fundKey || "").trim();
  if (fundType === "emergency") validateUuid(fundKey, "Emergency campaign");

  const memberUserId = role === "member"
    ? actor.userId
    : String(body?.memberUserId || "").trim();
  validateUuid(memberUserId, "Member");

  const requestedAmount = validateIntegerAmount(body?.amount);
  const purpose = fundType === "emergency"
    ? null
    : validateText(body?.purpose, "Purpose", 3, 200);
  const obligationKey = fundType === "emergency"
    ? `emergency-${fundKey}`
    : normalizeObligationKey(body?.obligationKey);
  let targetAmount = body?.obligationAmount === undefined
    ? requestedAmount
    : validateIntegerAmount(body.obligationAmount, "Obligation amount");

  const client = await getClient();
  let request;
  let member;
  let effectivePurpose = purpose;
  try {
    await client.query("BEGIN");
    const memberResult = await client.query(
      `SELECT id, full_name, phone
       FROM users
       WHERE id = $1
         AND LOWER(TRIM(role)) = ANY($2)
         AND LOWER(TRIM(account_status)) = 'approved'
         AND deleted_at IS NULL
       FOR SHARE`,
      [memberUserId, MEMBER_ROLES]
    );
    member = memberResult.rows[0];
    if (!member) throw createError("Approved member account not found.", 404);
    const phoneNumber = normalizeKenyanMobilePhone(member.phone || "");
    if (!phoneNumber) {
      throw createError("The member must update their account with a valid Kenyan mobile number before using STK Push.", 409);
    }

    if (fundType === "emergency") {
      const campaign = await client.query(
        `SELECT id, title, required_amount
         FROM emergency_campaigns
         WHERE id = $1 AND status = 'active'
         FOR SHARE`,
        [fundKey]
      );
      if (!campaign.rowCount) throw createError("Choose an active emergency campaign.", 409);
      effectivePurpose = campaign.rows[0].title;
      targetAmount = campaign.rows[0].required_amount;
    }

    let obligationResult = await client.query(
      `SELECT * FROM daraja_payment_obligations
       WHERE member_user_id = $1 AND fund_type = $2
         AND fund_key = $3 AND obligation_key = $4
       FOR UPDATE`,
      [memberUserId, fundType, fundKey, obligationKey]
    );
    if (!obligationResult.rowCount) {
      let policySnapshot = {};
      if (fundType === "welfare") {
        const requirement = await client.query(
          `SELECT amount
           FROM welfare_contribution_requirements
           WHERE ended_at IS NULL
           LIMIT 1`
        );
        if (!requirement.rowCount) {
          throw createError("A minimum welfare contribution must be configured before STK Push is available.", 409);
        }
        if (Number(targetAmount) < Number(requirement.rows[0].amount)) {
          throw createError(`The welfare obligation must be at least KSh ${requirement.rows[0].amount}.`, 400);
        }
        policySnapshot = { minimum_contribution: requirement.rows[0].amount };
      }

      await client.query(
        `INSERT INTO daraja_payment_obligations (
           member_user_id, fund_type, fund_key, obligation_key,
           purpose, target_amount, policy_snapshot, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'open')
         ON CONFLICT (member_user_id, fund_type, fund_key, obligation_key)
         DO NOTHING`,
        [
          memberUserId, fundType, fundKey, obligationKey, effectivePurpose,
          targetAmount, JSON.stringify(policySnapshot),
        ]
      );
      obligationResult = await client.query(
        `SELECT * FROM daraja_payment_obligations
         WHERE member_user_id = $1 AND fund_type = $2
           AND fund_key = $3 AND obligation_key = $4
         FOR UPDATE`,
        [memberUserId, fundType, fundKey, obligationKey]
      );
    }
    const obligation = obligationResult.rows[0];
    if (!obligation) throw createError("Unable to create the payment obligation.", 500);
    if (obligation.purpose !== effectivePurpose) {
      throw createError("This obligation reference is already tied to a different purpose.", 409);
    }
    if (fundType !== "emergency" && body?.obligationAmount !== undefined &&
        Number(obligation.target_amount) !== Number(targetAmount)) {
      throw createError("This obligation reference is already tied to a different amount.", 409);
    }
    if (obligation.status === "paid") {
      throw createError("This obligation has already been paid.", 409);
    }
    const pendingResult = await client.query(
      `SELECT r.*, o.member_user_id, o.fund_type, o.fund_key,
              o.obligation_key, o.purpose, o.target_amount, o.collected_amount,
              o.status AS obligation_status,
              GREATEST(o.target_amount - o.collected_amount, 0)::numeric(12,2) AS due_amount,
              member.full_name AS member_name
       FROM daraja_stk_requests r
       JOIN daraja_payment_obligations o ON o.id = r.obligation_id
       JOIN users member ON member.id = o.member_user_id
       WHERE r.obligation_id = $1
         AND (r.request_status IN ('initiating', 'pending')
              OR (r.request_status = 'succeeded' AND r.posting_status = 'pending'))
       ORDER BY r.attempt DESC LIMIT 1
       FOR UPDATE OF r`,
      [obligation.id]
    );
    if (pendingResult.rowCount) {
      await client.query("COMMIT");
      return { existing: true, request: asPublicRequest(pendingResult.rows[0]) };
    }
    if (obligation.status === "exception") {
      throw createError("This obligation is held for Treasurer investigation before another request can be made.", 409);
    }
    const dueAmount = Math.max(
      Number(obligation.target_amount) - Number(obligation.collected_amount),
      0
    );
    if (Number(requestedAmount) > dueAmount) {
      throw createError(
        `Requested amount exceeds the outstanding obligation of KSh ${dueAmount.toFixed(2)}. Overpayments require Treasurer review.`,
        409
      );
    }

    const due = Number(obligation.target_amount) - Number(obligation.collected_amount);
    if (Number(requestedAmount) > due) {
      throw createError(`The remaining obligation is KSh ${Math.max(due, 0).toFixed(2)}.`, 409);
    }

    const attemptResult = await client.query(
      `SELECT COALESCE(MAX(attempt), 0)::int + 1 AS next_attempt
       FROM daraja_stk_requests WHERE obligation_id = $1`,
      [obligation.id]
    );
    const inserted = await client.query(
      `INSERT INTO daraja_stk_requests (
         obligation_id, attempt, amount_requested, phone_number,
         created_by, provider_call_started_at
       )
       VALUES ($1, $2, $3, $4, $5, NOW())
       RETURNING id`,
      [
        obligation.id, attemptResult.rows[0].next_attempt,
        requestedAmount, phoneNumber, actor.userId,
      ]
    );
    request = await getRequest(client, inserted.rows[0].id);
    await client.query(
      `UPDATE daraja_payment_obligations
       SET status = 'pending', updated_at = NOW()
       WHERE id = $1`,
      [obligation.id]
    );
    await client.query("COMMIT");
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }

  const accountReference = `GC${request.id.replace(/-/g, "").slice(0, 10)}`;
  const description = request.purpose.replace(/[^A-Za-z0-9 ]/g, "").slice(0, 13) || "GCMS Payment";
  try {
    const response = await darajaClient.initiateStkPush(config, {
      phoneNumber: request.phone_number,
      amount: Number(request.amount_requested),
      accountReference,
      description,
    });
    const result = await query(
      `UPDATE daraja_stk_requests
       SET request_status = 'pending', verification_status = 'pending',
           merchant_request_id = $1, checkout_request_id = $2,
           result_description = $3, provider_response = $4::jsonb,
           updated_at = NOW()
       WHERE id = $5
       RETURNING id`,
      [
        response.MerchantRequestID, response.CheckoutRequestID,
        response.CustomerMessage || response.ResponseDescription || "STK prompt sent.",
        JSON.stringify(response), request.id,
      ]
    );
    const refreshed = await query(
      `SELECT r.*, o.member_user_id, o.fund_type, o.fund_key,
              o.obligation_key, o.purpose, o.target_amount, o.collected_amount,
              o.status AS obligation_status,
              GREATEST(o.target_amount - o.collected_amount, 0)::numeric(12,2) AS due_amount,
              member.full_name AS member_name
       FROM daraja_stk_requests r
       JOIN daraja_payment_obligations o ON o.id = r.obligation_id
       JOIN users member ON member.id = o.member_user_id
       WHERE r.id = $1`,
      [result.rows[0].id]
    );
    return { existing: false, request: asPublicRequest(refreshed.rows[0]) };
  } catch (error) {
    const conclusivelyRejected = error.conclusiveFailure === true;
    const client = await getClient();
    try {
      await client.query("BEGIN");
      const requestRow = await getRequest(client, request.id, { lock: true });
      await client.query(
        `UPDATE daraja_stk_requests
         SET request_status = $1,
             verification_status = $2,
             allocation_status = $3,
             posting_status = 'not_posted',
             result_description = $4,
             provider_response = $5::jsonb,
             updated_at = NOW()
         WHERE id = $6`,
        [
          conclusivelyRejected ? "failed" : "pending",
          conclusivelyRejected ? "failed" : "unverifiable",
          conclusivelyRejected ? "pending" : "exception",
          error.message,
          JSON.stringify(error.response || {}),
          request.id,
        ]
      );
      if (conclusivelyRejected) {
        await client.query(
          `UPDATE daraja_payment_obligations
           SET status = CASE WHEN collected_amount > 0 THEN 'partial' ELSE 'open' END,
               updated_at = NOW()
           WHERE id = $1`,
          [requestRow.obligation_id]
        );
      } else {
        await recordVerificationException(client, requestRow, "initiation_outcome_unknown", {
          message: "The provider response was inconclusive; investigate before retrying.",
        });
      }
      await client.query("COMMIT");
    } catch (updateError) {
      await rollback(client);
      throw updateError;
    } finally {
      client.release();
    }
    if (conclusivelyRejected) {
      throw createError(error.message || "Daraja rejected the STK Push request.", 502);
    }
    return { existing: false, outcomeUnknown: true, request: { ...asPublicRequest(request), request_status: "pending" } };
  }
}

async function listRequests({ actor, filters = {} }) {
  const role = String(actor.role || "").toLowerCase();
  const result = await query(
    `SELECT r.id, r.obligation_id, r.attempt, r.amount_requested,
            r.phone_number, r.checkout_request_id, r.request_status,
            r.verification_status, r.allocation_status, r.posting_status,
            r.actual_amount, r.mpesa_reference, r.result_description,
            r.requested_at, r.verified_at, r.posted_at,
            o.member_user_id, o.fund_type, o.fund_key, o.obligation_key,
            o.purpose, o.target_amount, o.collected_amount, o.status AS obligation_status,
            GREATEST(o.target_amount - o.collected_amount, 0)::numeric(12,2) AS due_amount,
            member.full_name AS member_name
     FROM daraja_stk_requests r
     JOIN daraja_payment_obligations o ON o.id = r.obligation_id
     JOIN users member ON member.id = o.member_user_id
     WHERE ($1::text <> 'member' OR o.member_user_id = $2)
       AND ($3::text IS NULL OR o.fund_type = $3)
       AND ($4::text IS NULL OR o.fund_key = $4)
       AND ($5::text IS NULL OR o.obligation_key = $5)
     ORDER BY r.requested_at DESC
     LIMIT 100`,
    [
      role,
      actor.userId,
      filters.fundType || null,
      filters.fundKey || null,
      filters.obligationKey || null,
    ]
  );
  return result.rows.map(asPublicRequest);
}

async function investigate({ actor, requestId, evidence }) {
  validateUuid(requestId, "Payment request");
  const config = getDarajaConfig();
  if (!config.ready) {
    throw createError("Daraja is unavailable. Keep the request pending and use the manual reconciliation process.", 503);
  }
  const requestResult = await query(
    `SELECT r.*, o.member_user_id, o.fund_type, o.fund_key,
            o.obligation_key, o.purpose, o.target_amount, o.collected_amount,
            o.status AS obligation_status
     FROM daraja_stk_requests r
     JOIN daraja_payment_obligations o ON o.id = r.obligation_id
     WHERE r.id = $1`,
    [requestId]
  );
  const request = requestResult.rows[0];
  if (!request) throw createError("Payment request was not found.", 404);
  if (!request.checkout_request_id) {
    throw createError("No provider reference exists yet. The outcome is unknown; do not retry until this is investigated.", 409);
  }

  let providerStatus;
  try {
    providerStatus = await darajaClient.queryStkPush(config, request.checkout_request_id);
  } catch (error) {
    const client = await getClient();
    try {
      await client.query("BEGIN");
      const locked = await getRequest(client, requestId, { lock: true });
      await recordVerificationException(client, locked, "status_query_unavailable", {
        message: error.message,
      });
      await client.query(
        `UPDATE daraja_stk_requests
         SET verification_status = 'unverifiable', request_status = 'pending',
             result_description = $1, updated_at = NOW()
         WHERE id = $2`,
        [error.message, requestId]
      );
      await client.query("COMMIT");
    } catch (updateError) {
      await rollback(client);
      throw updateError;
    } finally {
      client.release();
    }
    throw createError("Daraja could not conclusively resolve this request. It remains pending; do not retry.", 503);
  }

  const code = String(providerStatus.ResultCode ?? "");
  const description = String(providerStatus.ResultDesc || providerStatus.ResponseDescription || "");
  if (String(providerStatus.ResponseCode) === "0" && code && code !== "0") {
    if (!isInconclusiveResult(code, description)) {
      await setFailedRequest(requestId, code, description);
      return { failed: true, message: "Daraja confirmed that this payment was unsuccessful. A new request may now be initiated." };
    }
  }

  if (String(providerStatus.ResponseCode) !== "0" || code !== "0") {
    const client = await getClient();
    try {
      await client.query("BEGIN");
      const locked = await getRequest(client, requestId, { lock: true });
      await client.query(
        `UPDATE daraja_stk_requests
         SET request_status = 'pending', verification_status = 'unverifiable',
             allocation_status = 'exception', result_code = $1,
             result_description = $2, provider_response = $3::jsonb,
             updated_at = NOW()
         WHERE id = $4`,
        [code || null, description || "Daraja has not returned a conclusive result.",
          JSON.stringify(providerStatus), requestId]
      );
      await client.query(
        `UPDATE daraja_payment_obligations
         SET status = 'pending', updated_at = NOW()
         WHERE id = $1`,
        [locked.obligation_id]
      );
      await createException(client, {
        requestId,
        fundType: locked.fund_type,
        fundKey: locked.fund_key,
        memberUserId: locked.member_user_id,
        type: "status_unresolved",
        details: { result_code: code || null, description },
      });
      await client.query("COMMIT");
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
    return { pending: true, message: "Payment status remains inconclusive. No balance was changed." };
  }

  if (!evidence || typeof evidence !== "object") {
    const client = await getClient();
    try {
      await client.query("BEGIN");
      const locked = await getRequest(client, requestId, { lock: true });
      await client.query(
        `UPDATE daraja_stk_requests
         SET request_status = 'pending', verification_status = 'unverifiable',
             allocation_status = 'exception', result_code = '0',
             result_description = $1, provider_response = $2::jsonb,
             updated_at = NOW()
         WHERE id = $3`,
        [description || "Daraja query confirms success; receipt metadata is required for allocation.",
          JSON.stringify(providerStatus), requestId]
      );
      await createException(client, {
        requestId,
        fundType: locked.fund_type,
        fundKey: locked.fund_key,
        memberUserId: locked.member_user_id,
        type: "callback_missing_success_verified",
        details: { message: "Status query shows success but receipt details need Treasurer verification." },
      });
      await client.query("COMMIT");
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
    return { pending: true, evidenceRequired: true, message: "Daraja reports success. Enter the receipt details from the M-Pesa statement to complete verification." };
  }

  const result = await verifyPaymentDetails(requestId, {
    amount: evidence.amount,
    reference: evidence.mpesaReference,
    phoneNumber: evidence.phoneNumber,
    transactionAt: evidence.transactionAt,
  }, {
    verifiedBy: actor.userId,
    queryResponse: providerStatus,
  });
  return result;
}

async function processCallback(eventId) {
  const eventResult = await query(
    `SELECT id, stk_request_id, payload, checkout_request_id, merchant_request_id
     FROM daraja_callback_events
     WHERE id = $1`,
    [eventId]
  );
  const event = eventResult.rows[0];
  if (!event?.stk_request_id) return;
  const callback = event.payload?.Body?.stkCallback;
  if (!callback) return;

  const config = getDarajaConfig();
  if (!config.ready) return;
  let status;
  try {
    status = await darajaClient.queryStkPush(config, event.checkout_request_id);
  } catch (error) {
    const client = await getClient();
    try {
      await client.query("BEGIN");
      const request = await getRequest(client, event.stk_request_id, { lock: true });
      await recordVerificationException(client, request, "status_query_unavailable", {
        message: error.message,
      });
      await client.query(
        `UPDATE daraja_stk_requests
         SET request_status = 'pending', verification_status = 'unverifiable',
             result_description = $1, updated_at = NOW()
         WHERE id = $2`,
        [error.message, request.id]
      );
      await client.query(
        `UPDATE daraja_callback_events
         SET status = 'received', result_note = $2
         WHERE id = $1`,
        [eventId, "Status query unavailable; callback retained for investigation."]
      );
      await client.query("COMMIT");
    } catch (updateError) {
      await rollback(client);
      throw updateError;
    } finally {
      client.release();
    }
    return;
  }

  const callbackCode = String(callback.ResultCode ?? "");
  const queryCode = String(status.ResultCode ?? "");
  if (String(status.ResponseCode) !== "0" || !queryCode) {
    const client = await getClient();
    try {
      await client.query("BEGIN");
      const request = await getRequest(client, event.stk_request_id, { lock: true });
      await recordVerificationException(client, request, "status_unresolved", {
        result_code: queryCode || null,
        description: status.ResultDesc || status.ResponseDescription || "",
      });
      await client.query(
        `UPDATE daraja_stk_requests
         SET request_status = 'pending', verification_status = 'unverifiable',
             result_code = $1, result_description = $2,
             provider_response = $3::jsonb, updated_at = NOW()
         WHERE id = $4`,
        [queryCode || null, status.ResultDesc || status.ResponseDescription || "",
          JSON.stringify(status), request.id]
      );
      await client.query(
        `UPDATE daraja_callback_events
         SET status = 'received', result_note = 'Daraja status query is inconclusive.'
         WHERE id = $1`,
        [eventId]
      );
      await client.query("COMMIT");
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
    return;
  }

  if (queryCode !== callbackCode) {
    const client = await getClient();
    try {
      await client.query("BEGIN");
      const request = await getRequest(client, event.stk_request_id, { lock: true });
      await recordVerificationException(client, request, "callback_conflict", {
        callback_result_code: callbackCode,
        query_result_code: queryCode,
      });
      await client.query(
        `UPDATE daraja_stk_requests
         SET verification_status = 'conflict', allocation_status = 'exception',
             result_code = $1, result_description = 'Callback and status query disagree.',
             provider_response = $2::jsonb, updated_at = NOW()
         WHERE id = $3`,
        [queryCode, JSON.stringify(status), request.id]
      );
      await client.query(
        `UPDATE daraja_callback_events
         SET status = 'quarantined', result_note = 'Callback and status query disagree.',
             processed_at = NOW()
         WHERE id = $1`,
        [eventId]
      );
      await client.query("COMMIT");
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
    return;
  }

  const description = String(status.ResultDesc || callback.ResultDesc || "");
  if (queryCode !== "0") {
    if (isInconclusiveResult(queryCode, description)) {
      const client = await getClient();
      try {
        await client.query("BEGIN");
        const request = await getRequest(client, event.stk_request_id, { lock: true });
        await recordVerificationException(client, request, "status_unresolved", {
          result_code: queryCode,
          description,
        });
        await client.query(
          `UPDATE daraja_stk_requests
           SET request_status = 'pending', verification_status = 'unverifiable',
               result_code = $1, result_description = $2, updated_at = NOW()
           WHERE id = $3`,
          [queryCode, description, request.id]
        );
        await client.query(
          `UPDATE daraja_callback_events SET status = 'received', result_note = $2
           WHERE id = $1`,
          [eventId, "Callback indicates a timeout or unresolved outcome."]
        );
        await client.query("COMMIT");
      } catch (error) {
        await rollback(client);
        throw error;
      } finally {
        client.release();
      }
      return;
    }
    await setFailedRequest(event.stk_request_id, queryCode, description, eventId);
    return;
  }

  const values = metadataItems(callback);
  if (!values) {
    const client = await getClient();
    try {
      await client.query("BEGIN");
      const request = await getRequest(client, event.stk_request_id, { lock: true });
      await recordVerificationException(client, request, "callback_conflict", {
        message: "Successful callback omitted payment metadata.",
      });
      await client.query(
        `UPDATE daraja_callback_events SET status = 'quarantined',
           result_note = 'Successful callback omitted payment metadata.',
           processed_at = NOW() WHERE id = $1`,
        [eventId]
      );
      await client.query("COMMIT");
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
    return;
  }

  await verifyPaymentDetails(event.stk_request_id, {
    callback,
    amount: values.Amount,
    reference: values.MpesaReceiptNumber,
    phoneNumber: values.PhoneNumber,
    transactionDate: values.TransactionDate,
  }, {
    eventId,
    queryResponse: status,
  });
}

async function receiveCallback(payload) {
  const safePayload = payload ?? {};
  const hash = crypto.createHash("sha256").update(stableJson(safePayload)).digest("hex");
  const callback = payload?.Body?.stkCallback;
  const checkoutId = typeof callback?.CheckoutRequestID === "string"
    ? callback.CheckoutRequestID
    : null;
  const merchantId = typeof callback?.MerchantRequestID === "string"
    ? callback.MerchantRequestID
    : null;
  const client = await getClient();
  let eventId;
  try {
    await client.query("BEGIN");
    const eventInsert = await client.query(
      `INSERT INTO daraja_callback_events (
         checkout_request_id, merchant_request_id, payload_hash, payload
       )
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (payload_hash) DO NOTHING
       RETURNING id`,
      [checkoutId, merchantId, hash, JSON.stringify(safePayload)]
    );
    if (!eventInsert.rowCount) {
      await client.query("COMMIT");
      return { duplicate: true };
    }
    eventId = eventInsert.rows[0].id;
    const requestResult = checkoutId
      ? await client.query(
        `SELECT r.id, r.merchant_request_id, r.checkout_request_id,
                o.member_user_id, o.fund_type, o.fund_key
         FROM daraja_stk_requests r
         JOIN daraja_payment_obligations o ON o.id = r.obligation_id
         WHERE r.checkout_request_id = $1
         FOR UPDATE OF r`,
        [checkoutId]
      )
      : { rows: [] };
    const request = requestResult.rows[0];
    if (!request || request.merchant_request_id !== merchantId) {
      if (request) {
        await client.query(
          `UPDATE daraja_stk_requests
           SET verification_status = 'conflict', allocation_status = 'exception',
               updated_at = NOW()
           WHERE id = $1`,
          [request.id]
        );
        await client.query(
          `UPDATE daraja_payment_obligations
           SET status = 'exception', updated_at = NOW()
           WHERE id = (
             SELECT obligation_id FROM daraja_stk_requests WHERE id = $1
           )`,
          [request.id]
        );
      }
      await client.query(
        `UPDATE daraja_callback_events
         SET status = 'quarantined',
             result_note = 'Callback could not be securely matched to the original request.',
             processed_at = NOW()
         WHERE id = $1`,
        [eventId]
      );
      await client.query(
        `INSERT INTO payment_reconciliation_exceptions (
           stk_request_id, fund_type, fund_key, member_user_id,
           exception_type, details
         )
         VALUES ($1, $2, $3, $4, 'unmatched_callback', $5::jsonb)`,
        [
          request?.id || null, request?.fund_type || "other",
          request?.fund_key || "unknown", request?.member_user_id || null,
          JSON.stringify({
            callback_checkout_request_id: checkoutId,
            callback_merchant_request_id: merchantId,
            message: request ? "Merchant request ID did not match." : "No original request matched.",
          }),
        ]
      );
      await client.query("COMMIT");
      return { quarantined: true };
    }

    await client.query(
      `UPDATE daraja_callback_events SET stk_request_id = $1 WHERE id = $2`,
      [request.id, eventId]
    );
    await client.query("COMMIT");
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }

  processCallback(eventId).catch((error) => {
    console.error("Daraja callback processing failed:", {
      eventId,
      message: error.message,
    });
  });
  return { accepted: true };
}

async function getReconciliationExceptions({ limit = 100 } = {}) {
  const safeLimit = Math.min(Math.max(Number.parseInt(limit, 10) || 100, 1), 200);
  const result = await query(
    `SELECT exception.id, exception.stk_request_id, exception.fund_type,
            exception.fund_key, exception.member_user_id, member.full_name AS member_name,
            exception.exception_type, exception.normalized_mpesa_reference,
            exception.status, exception.details, exception.created_at,
            request.amount_requested, request.actual_amount,
            request.request_status, request.verification_status,
            request.allocation_status, request.posting_status,
            obligation.purpose
     FROM payment_reconciliation_exceptions exception
     LEFT JOIN users member ON member.id = exception.member_user_id
     LEFT JOIN daraja_stk_requests request ON request.id = exception.stk_request_id
     LEFT JOIN daraja_payment_obligations obligation ON obligation.id = request.obligation_id
     WHERE exception.status = 'open'
     ORDER BY exception.created_at ASC
     LIMIT $1`,
    [safeLimit]
  );
  return result.rows;
}

async function resolveException({ actor, exceptionId, action, note, memberUserId }) {
  validateUuid(exceptionId, "Exception");
  const resolutionNote = validateText(note, "Resolution note", 5, 1000);
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const exceptionResult = await client.query(
      `SELECT * FROM payment_reconciliation_exceptions
       WHERE id = $1 AND status = 'open'
       FOR UPDATE`,
      [exceptionId]
    );
    const exception = exceptionResult.rows[0];
    if (!exception) throw createError("Open reconciliation exception not found.", 404);
    const role = String(actor.role || "").toLowerCase();

    if (action === "post_verified_amount") {
      if (role !== "treasurer") {
        throw createError("Only the Treasurer may approve a verified amount mismatch for posting.", 403);
      }
      if (!exception.stk_request_id || exception.exception_type !== "amount_mismatch") {
        throw createError("This exception is not an amount mismatch that can be posted.", 409);
      }
      const request = await getRequest(client, exception.stk_request_id, { lock: true });
      if (!request || request.verification_status !== "verified" ||
          request.posting_status === "posted") {
        throw createError("The payment is not fully verified or has already been posted.", 409);
      }
      await client.query(
        `UPDATE daraja_stk_requests
         SET allocation_status = 'ready', updated_at = NOW()
         WHERE id = $1`,
        [request.id]
      );
      const posting = await postVerifiedPayment(client, request, { reviewedBy: actor.userId });
      if (!posting.posted) {
        throw createError("Payment remains in the reconciliation queue and was not posted.", 409);
      }
    } else if (action === "confirm_unpaid") {
      if (role !== "treasurer") {
        throw createError("Only the Treasurer may confirm an unresolved request as unpaid.", 403);
      }
      if (!exception.stk_request_id ||
          !["initiation_outcome_unknown", "status_query_unavailable", "status_unresolved"].includes(exception.exception_type)) {
        throw createError("This exception cannot be resolved as an unpaid request.", 409);
      }
      const request = await getRequest(client, exception.stk_request_id, { lock: true });
      if (!request || request.posting_status === "posted" || request.actual_amount) {
        throw createError("This request has verified payment details and cannot be marked unpaid.", 409);
      }
      await client.query(
        `UPDATE daraja_stk_requests
         SET request_status = 'failed', verification_status = 'failed',
             allocation_status = 'pending', posting_status = 'not_posted',
             result_code = 'TREASURER_CONFIRMED_UNPAID',
             result_description = $1, verified_by = $2, verified_at = NOW(),
             verification_evidence = $3::jsonb, updated_at = NOW()
         WHERE id = $4`,
        [
          resolutionNote, actor.userId,
          JSON.stringify({ source: "treasurer_investigation", decision: "confirmed_unpaid", note: resolutionNote }),
          request.id,
        ]
      );
      await client.query(
        `UPDATE daraja_payment_obligations
         SET status = CASE WHEN collected_amount > 0 THEN 'partial' ELSE 'open' END,
             updated_at = NOW()
         WHERE id = $1`,
        [request.obligation_id]
      );
    } else if (action === "assign_unmatched_till") {
      if (role !== "chairperson") {
        throw createError("Only the Chairperson may assign an unmatched Till payment.", 403);
      }
      if (exception.exception_type !== "unmatched_till" ||
          exception.fund_type !== "welfare" || !memberUserId) {
        throw createError("This exception is not an assignable unmatched Till payment.", 409);
      }
      validateUuid(memberUserId, "Member");
      const memberResult = await client.query(
        `SELECT id, full_name
         FROM users
         WHERE id = $1
           AND LOWER(TRIM(role)) = ANY($2)
           AND LOWER(TRIM(account_status)) = 'approved'
           AND deleted_at IS NULL
         FOR SHARE`,
        [memberUserId, MEMBER_ROLES]
      );
      const member = memberResult.rows[0];
      if (!member) throw createError("Select an approved member account.", 404);
      const attempted = exception.details?.attempted;
      if (!attempted || !attempted.mpesa_reference || !attempted.amount) {
        throw createError("The unmatched Till details are incomplete.", 409);
      }

      await client.query("SELECT pg_advisory_xact_lock($1)", [WELFARE_LOCK_ID]);
      const transaction = await client.query(
        `INSERT INTO welfare_transactions (
           member_user_id, entered_member_name, amount, paid_at,
           mpesa_reference, normalized_mpesa_reference, status, notes,
           created_by, updated_by, payment_method, payment_origin
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $8, $9, 'mpesa', 'manual')
         RETURNING id`,
        [
          member.id, member.full_name, attempted.amount,
          attempted.paid_at || new Date().toISOString(), attempted.mpesa_reference,
          normalizeReference(attempted.mpesa_reference), attempted.notes || resolutionNote,
          attempted.created_by || actor.userId, actor.userId,
        ]
      );
      if (!transaction.rowCount) {
        await client.query("COMMIT");
        return { resolved: false, duplicate: true };
      }
      const balance = await client.query(
        `SELECT COALESCE(SUM(
           CASE WHEN entry_type = 'deposit' THEN amount ELSE -amount END
         ), 0)::numeric(12,2) AS balance
         FROM welfare_ledger_entries
         WHERE member_user_id = $1`,
        [member.id]
      );
      const before = Number(balance.rows[0].balance);
      const after = (before + Number(attempted.amount)).toFixed(2);
      await client.query(
        `INSERT INTO welfare_ledger_entries (
           member_user_id, entry_type, amount, balance_before, balance_after,
           recorded_by, description, source_payment_reference,
           source_transaction_id, payment_method, payment_origin
         )
         VALUES ($1, 'deposit', $2, $3, $4, $5, $6, $7, $8, 'mpesa', 'manual')`,
        [
          member.id, attempted.amount, before.toFixed(2), after, actor.userId,
          "Chairperson-authorized unmatched Till allocation",
          attempted.mpesa_reference, transaction.rows[0].id,
        ]
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, new_values)
         VALUES ($1, 'unmatched_till_allocated', 'welfare_transaction', $2, $3::jsonb)`,
        [
          actor.userId, transaction.rows[0].id,
          JSON.stringify({ exception_id: exception.id, member_user_id: member.id, note: resolutionNote }),
        ]
      );
    } else if (action === "dismiss_duplicate") {
      if (!["treasurer", "chairperson"].includes(role) ||
          !["duplicate_mpesa_reference", "historical_duplicate_reference"].includes(exception.exception_type)) {
        throw createError("This exception cannot be dismissed with that action.", 403);
      }
      if (exception.stk_request_id) {
        throw createError("A Daraja reference conflict needs a separate payment investigation and cannot be dismissed as a manual duplicate.", 409);
      }
    } else {
      throw createError("Choose a supported reconciliation action.");
    }

    await client.query(
      `UPDATE payment_reconciliation_exceptions
       SET status = 'resolved', resolution_note = $1,
           resolved_by = $2, resolved_at = NOW()
       WHERE id = $3`,
      [resolutionNote, actor.userId, exception.id]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, new_values)
       VALUES ($1, 'payment_reconciliation_resolved', 'payment_reconciliation_exception', $2, $3::jsonb)`,
      [actor.userId, exception.id, JSON.stringify({ action, note: resolutionNote })]
    );
    await client.query("COMMIT");
    return { resolved: true };
  } catch (error) {
    await rollback(client);
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  getPublicReadiness,
  initiate,
  listRequests,
  investigate,
  receiveCallback,
  getReconciliationExceptions,
  resolveException,
};
