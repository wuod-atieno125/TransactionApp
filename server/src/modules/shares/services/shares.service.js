const crypto = require("crypto");
const { getClient, query } = require("../../../config/database");

const OFFICIAL_ROLES = ["treasurer", "chairperson", "secretary"];
const SHARE_LOCK_ID = 284732;

function createError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function validateAmount(value, field = "Amount") {
  if (
    (typeof value !== "string" && typeof value !== "number") ||
    !/^\d{1,10}(\.\d{1,2})?$/.test(String(value).trim()) ||
    Number(value) <= 0
  ) {
    throw createError(`${field} must be a positive amount with no more than two decimal places.`);
  }
  return Number(value).toFixed(2);
}

function validatePaymentMethod(value) {
  const paymentMethod = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!["cash", "mpesa"].includes(paymentMethod)) {
    throw createError("Select Cash or M-Pesa as the payment method.");
  }
  return paymentMethod;
}

function validateMemberId(value) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || "")) {
    throw createError("Member user ID must be a valid UUID.");
  }
}

function createReference(prefix) {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, "").toUpperCase()}`;
}

function amountToCents(value) {
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
}

async function getBalance(client, memberUserId) {
  const result = await client.query(
    `SELECT COALESCE(SUM(
       CASE WHEN entry_type = 'deposit' THEN amount ELSE -amount END
     ), 0)::numeric(12,2) AS balance
     FROM shares_ledger_entries
     WHERE member_user_id = $1`,
    [memberUserId]
  );
  return Number(result.rows[0].balance);
}

async function getReservedAmount(client, memberUserId, excludeRequestId = null) {
  const result = await client.query(
    `SELECT COALESCE(SUM(requested_amount), 0)::numeric(12,2) AS reserved
     FROM shares_withdrawal_requests
     WHERE member_user_id = $1
       AND status = 'approved'
       AND ($2::uuid IS NULL OR id <> $2)`,
    [memberUserId, excludeRequestId]
  );
  return Number(result.rows[0].reserved);
}

async function recordDeposit({ memberUserId, amount, paymentMethod, mpesaReference, notes, userId }) {
  validateMemberId(memberUserId);
  const normalizedAmount = validateAmount(amount);
  const normalizedPaymentMethod = validatePaymentMethod(paymentMethod);
  const mpesaReceiptReference = typeof mpesaReference === "string" ? mpesaReference.trim() : "";
  if (normalizedPaymentMethod === "mpesa" && !mpesaReceiptReference) {
    throw createError("M-Pesa reference is required for an M-Pesa deposit.");
  }
  if (mpesaReceiptReference.length > 100) throw createError("M-Pesa reference cannot exceed 100 characters.");
  if (notes !== undefined && notes !== null && typeof notes !== "string") {
    throw createError("Notes must be text.");
  }
  const normalizedNotes = typeof notes === "string" ? notes.trim() || null : null;
  if (normalizedNotes && normalizedNotes.length > 1000) {
    throw createError("Notes cannot exceed 1,000 characters.");
  }

  const client = await getClient();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [SHARE_LOCK_ID]);

    const memberResult = await client.query(
      `SELECT id, full_name
       FROM users
       WHERE id = $1
         AND LOWER(TRIM(role)) IN ('member', 'chairperson', 'secretary', 'treasurer')
         AND LOWER(TRIM(account_status)) = 'approved'
         AND deleted_at IS NULL
       FOR UPDATE`,
      [memberUserId]
    );
    const member = memberResult.rows[0];
    if (!member) throw createError("Approved member account not found.", 404);

    const balanceBefore = await getBalance(client, memberUserId);
    const balanceAfter = balanceBefore + Number(normalizedAmount);
    const internalReference = createReference("SHR");
    const entryResult = await client.query(
      `INSERT INTO shares_ledger_entries
       (member_user_id, entry_type, amount, balance_before, balance_after,
        reference, payment_method, recorded_by, notes, mpesa_reference)
       VALUES ($1, 'deposit', $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        memberUserId, normalizedAmount, balanceBefore.toFixed(2),
        balanceAfter.toFixed(2), internalReference, normalizedPaymentMethod,
        userId, normalizedNotes, mpesaReceiptReference || null,
      ]
    );
    if (!entryResult.rowCount) {
      const exception = mpesaReceiptReference
        ? await client.query(
          `SELECT id, exception_type
           FROM payment_reconciliation_exceptions
           WHERE fund_type = 'shares'
             AND normalized_mpesa_reference =
                 UPPER(REGEXP_REPLACE($1, '[^[:alnum:]]', '', 'g'))
             AND status = 'open'
             AND details -> 'attempted' ->> 'recorded_by' = $2
           ORDER BY created_at DESC
           LIMIT 1`,
          [mpesaReceiptReference, userId]
        )
        : { rows: [] };
      await client.query("COMMIT");
      return {
        reconciliationRequired: true,
        exceptionId: exception.rows[0]?.id || null,
        exceptionType: exception.rows[0]?.exception_type || "duplicate_mpesa_reference",
      };
    }
    const entry = entryResult.rows[0];

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, new_values)
       VALUES ($1, 'shares_deposit_recorded', 'shares_ledger_entry', $2, $3::jsonb)`,
      [userId, entry.id, JSON.stringify(entry)]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       VALUES ($1, 'shares_deposit_recorded', 'Shares deposit recorded', $2),
              ($1, 'shares_balance_changed', 'Shares balance updated', $3)`,
      [
        memberUserId,
        `A shares deposit of KSh ${normalizedAmount} was recorded by ${normalizedPaymentMethod === "cash" ? "Cash" : "M-Pesa"}. Reference: ${entry.reference}.`,
        `Your shares balance is now KSh ${balanceAfter.toFixed(2)}.`,
      ]
    );

    await client.query("COMMIT");
    return entry;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function requestWithdrawal({ amount, reasonOptionId, otherReason, userId }) {
  const requestedAmount = validateAmount(amount, "Requested amount");
  const hasReasonOption = typeof reasonOptionId === "string" && reasonOptionId.trim() !== "";
  if (hasReasonOption) {
    validateMemberId(reasonOptionId);
    if (otherReason !== undefined && otherReason !== null && otherReason !== "") {
      throw createError("Choose a listed reason or provide an other reason, not both.");
    }
  } else if (
    typeof otherReason !== "string" ||
    otherReason.trim().length < 3 ||
    otherReason.trim().length > 1000
  ) {
    throw createError("Select a listed reason or provide an other reason between 3 and 1,000 characters.");
  }
  const normalizedOtherReason = hasReasonOption ? null : otherReason.trim();

  const client = await getClient();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [SHARE_LOCK_ID]);

    const memberResult = await client.query(
      `SELECT id, full_name
       FROM users
       WHERE id = $1
         AND LOWER(TRIM(role)) = 'member'
         AND LOWER(TRIM(account_status)) = 'approved'
         AND deleted_at IS NULL
       FOR UPDATE`,
      [userId]
    );
    const member = memberResult.rows[0];
    if (!member) throw createError("Active member account not found.", 404);

    let reasonOption = null;
    if (hasReasonOption) {
      const reasonResult = await client.query(
        `SELECT id, label
         FROM shares_withdrawal_reasons
         WHERE id = $1 AND is_active
         FOR SHARE`,
        [reasonOptionId]
      );
      reasonOption = reasonResult.rows[0];
      if (!reasonOption) {
        throw createError("That withdrawal reason is no longer available. Choose another reason.", 409);
      }
    }
    const reason = reasonOption ? reasonOption.label : normalizedOtherReason;
    const reasonType = reasonOption ? "listed" : "other";

    const balance = await getBalance(client, userId);
    const reserved = await getReservedAmount(client, userId);
    const requestedCents = amountToCents(requestedAmount);
    const balanceCents = amountToCents(balance.toFixed(2));
    const availableCents = amountToCents(Math.max(balance - reserved, 0).toFixed(2));
    if (requestedCents > balanceCents) {
      throw createError("Requested amount exceeds your individual shares balance.", 409);
    }
    if (requestedCents > availableCents) {
      throw createError("Requested amount exceeds your available shares balance.", 409);
    }

    const requestResult = await client.query(
      `INSERT INTO shares_withdrawal_requests
       (member_user_id, requested_amount, reason, reason_option_id, reason_type)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [userId, requestedAmount, reason, reasonOption?.id || null, reasonType]
    );
    const request = requestResult.rows[0];
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, new_values)
       VALUES ($1, 'shares_withdrawal_requested', 'shares_withdrawal_request', $2, $3::jsonb)`,
      [userId, request.id, JSON.stringify(request)]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       SELECT id, 'shares_withdrawal_requested', 'Shares withdrawal request',
              $1
       FROM users
       WHERE LOWER(TRIM(role)) IN ('treasurer', 'chairperson')
         AND LOWER(TRIM(account_status)) = 'approved'
         AND deleted_at IS NULL
       UNION ALL
       SELECT $2, 'shares_withdrawal_requested', 'Shares withdrawal request received',
              'Your shares withdrawal request has been submitted to the chairperson.'`,
      [
        `${member.full_name} requested a shares withdrawal of KSh ${requestedAmount}.`,
        userId,
      ]
    );

    await client.query("COMMIT");
    return request;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function decideWithdrawal({ requestId, approved, decisionNote, userId }) {
  validateMemberId(requestId);
  if (typeof approved !== "boolean") {
    throw createError("Choose whether to approve or reject this request.");
  }
  if (decisionNote !== undefined && decisionNote !== null && typeof decisionNote !== "string") {
    throw createError("Decision note must be text.");
  }
  const note = typeof decisionNote === "string" ? decisionNote.trim() || null : null;
  if (note && note.length > 1000) throw createError("Decision note cannot exceed 1,000 characters.");

  const client = await getClient();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [SHARE_LOCK_ID]);

    const requestResult = await client.query(
      `SELECT * FROM shares_withdrawal_requests WHERE id = $1 FOR UPDATE`,
      [requestId]
    );
    const request = requestResult.rows[0];
    if (!request || request.status !== "pending") {
      throw createError("Pending shares withdrawal request not found.", 404);
    }
    if (approved) {
      const balance = await getBalance(client, request.member_user_id);
      const reserved = await getReservedAmount(client, request.member_user_id);
      const requestedCents = amountToCents(request.requested_amount);
      const balanceCents = amountToCents(balance.toFixed(2));
      const availableCents = amountToCents(Math.max(balance - reserved, 0).toFixed(2));
      if (requestedCents > balanceCents) {
        throw createError("The request exceeds the member's individual shares balance.", 409);
      }
      if (requestedCents > availableCents) {
        throw createError("The request now exceeds the member's available shares balance.", 409);
      }
    }

    const result = await client.query(
      `UPDATE shares_withdrawal_requests
       SET status = $1, reviewed_by = $2, reviewed_at = NOW(), decision_note = $3
       WHERE id = $4
       RETURNING *`,
      [approved ? "approved" : "rejected", userId, note, requestId]
    );
    const updatedRequest = result.rows[0];
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, old_values, new_values)
       VALUES ($1, $2, 'shares_withdrawal_request', $3, $4::jsonb, $5::jsonb)`,
      [
        userId,
        approved ? "shares_withdrawal_approved" : "shares_withdrawal_rejected",
        requestId,
        JSON.stringify(request),
        JSON.stringify(updatedRequest),
      ]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       VALUES ($1, 'shares_withdrawal_decided', 'Shares withdrawal request decided', $2)`,
      [
        request.member_user_id,
        `Your shares withdrawal request was ${approved ? "approved" : "rejected"}${note ? `: ${note}` : "."}`,
      ]
    );

    await client.query("COMMIT");
    return updatedRequest;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function completeWithdrawal({
  requestId,
  actualWithdrawalDate,
  reference,
  paymentMethod,
  userId,
}) {
  validateMemberId(requestId);
  const normalizedPaymentMethod = validatePaymentMethod(paymentMethod);
  if (
    typeof actualWithdrawalDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(actualWithdrawalDate) ||
    Number.isNaN(Date.parse(`${actualWithdrawalDate}T00:00:00Z`)) ||
    new Date(`${actualWithdrawalDate}T00:00:00Z`).toISOString().slice(0, 10) !== actualWithdrawalDate
  ) {
    throw createError("Enter a valid actual withdrawal date.");
  }
  const normalizedReference = typeof reference === "string" ? reference.trim() : "";
  if (!normalizedReference || normalizedReference.length > 100) {
    throw createError("Enter a transaction reference up to 100 characters.");
  }

  const client = await getClient();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock($1)", [SHARE_LOCK_ID]);

    const requestResult = await client.query(
      `SELECT * FROM shares_withdrawal_requests WHERE id = $1 FOR UPDATE`,
      [requestId]
    );
    const request = requestResult.rows[0];
    if (!request || request.status !== "approved") {
      throw createError("Only an approved shares withdrawal can be completed.", 409);
    }

    const balanceBefore = await getBalance(client, request.member_user_id);
    const amount = Number(request.requested_amount);
    if (amountToCents(request.requested_amount) > amountToCents(balanceBefore.toFixed(2))) {
      throw createError("Withdrawal amount exceeds the member's available shares balance.", 409);
    }
    const balanceAfter = balanceBefore - amount;
    const entryResult = await client.query(
      `INSERT INTO shares_ledger_entries
       (member_user_id, entry_type, amount, balance_before, balance_after,
        reference, payment_method, withdrawal_request_id, recorded_by)
       VALUES ($1, 'withdrawal', $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        request.member_user_id, request.requested_amount, balanceBefore.toFixed(2),
        balanceAfter.toFixed(2), normalizedReference, normalizedPaymentMethod,
        request.id, userId,
      ]
    );
    const entry = entryResult.rows[0];
    const completedResult = await client.query(
      `UPDATE shares_withdrawal_requests
       SET status = 'completed', completed_by = $1, completed_at = NOW(),
           actual_withdrawal_date = $2, withdrawal_reference = $3
       WHERE id = $4
       RETURNING *`,
      [userId, actualWithdrawalDate, normalizedReference, request.id]
    );
    const completedRequest = completedResult.rows[0];

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, old_values, new_values)
       VALUES ($1, 'shares_withdrawal_completed', 'shares_withdrawal_request', $2, $3::jsonb, $4::jsonb)`,
      [
        userId,
        request.id,
        JSON.stringify(request),
        JSON.stringify({ ...completedRequest, payment_method: normalizedPaymentMethod }),
      ]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       VALUES ($1, 'shares_withdrawal_completed', 'Shares withdrawal completed', $2),
              ($1, 'shares_balance_changed', 'Shares balance updated', $3)`,
      [
        request.member_user_id,
        `A shares withdrawal of KSh ${request.requested_amount} was paid by ${normalizedPaymentMethod === "cash" ? "Cash" : "M-Pesa"} on ${actualWithdrawalDate}. Reference: ${normalizedReference}.`,
        `Your shares balance is now KSh ${balanceAfter.toFixed(2)}.`,
      ]
    );

    await client.query("COMMIT");
    return { ...completedRequest, ledger_entry: entry };
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") {
      throw createError("This shares transaction reference has already been recorded.", 409);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function listWithdrawalReasons(role) {
  const activeOnly = role === "member";
  const result = await query(
    `SELECT id, label, is_active, created_by, created_at, updated_by, updated_at
     FROM shares_withdrawal_reasons
     WHERE ($1 = FALSE OR is_active)
     ORDER BY is_active DESC, LOWER(label), created_at`,
    [activeOnly]
  );
  return result.rows;
}

async function addWithdrawalReason({ label, userId }) {
  if (typeof label !== "string" || label.trim().length < 3 || label.trim().length > 160) {
    throw createError("A withdrawal reason must be between 3 and 160 characters.");
  }
  const normalizedLabel = label.trim();
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `INSERT INTO shares_withdrawal_reasons (label, created_by)
       VALUES ($1, $2)
       RETURNING id, label, is_active, created_by, created_at, updated_by, updated_at`,
      [normalizedLabel, userId]
    );
    const reason = result.rows[0];
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, new_values)
       VALUES ($1, 'shares_withdrawal_reason_added', 'shares_withdrawal_reason', $2, $3::jsonb)`,
      [userId, reason.id, JSON.stringify(reason)]
    );
    await client.query("COMMIT");
    return reason;
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") {
      throw createError("That withdrawal reason is already on the active list.", 409);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function setWithdrawalReasonActive({ reasonId, isActive, userId }) {
  validateMemberId(reasonId);
  if (typeof isActive !== "boolean") {
    throw createError("Choose whether the withdrawal reason should be active.");
  }

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const previousResult = await client.query(
      `SELECT id, label, is_active, created_by, created_at, updated_by, updated_at
       FROM shares_withdrawal_reasons
       WHERE id = $1
       FOR UPDATE`,
      [reasonId]
    );
    const previous = previousResult.rows[0];
    if (!previous) throw createError("Shares withdrawal reason not found.", 404);
    if (previous.is_active === isActive) {
      await client.query("COMMIT");
      return previous;
    }

    const updatedResult = await client.query(
      `UPDATE shares_withdrawal_reasons
       SET is_active = $1, updated_by = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING id, label, is_active, created_by, created_at, updated_by, updated_at`,
      [isActive, userId, reasonId]
    );
    const updated = updatedResult.rows[0];
    await client.query(
      `INSERT INTO audit_logs (
         actor_user_id, action, target_type, target_id, old_values, new_values
       )
       VALUES ($1, $2, 'shares_withdrawal_reason', $3, $4::jsonb, $5::jsonb)`,
      [
        userId,
        isActive ? "shares_withdrawal_reason_activated" : "shares_withdrawal_reason_deactivated",
        reasonId,
        JSON.stringify(previous),
        JSON.stringify(updated),
      ]
    );
    await client.query("COMMIT");
    return updated;
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") {
      throw createError("An active withdrawal reason with that label already exists.", 409);
    }
    throw error;
  } finally {
    client.release();
  }
}

async function deleteWithdrawalReason({ reasonId, userId }) {
  validateMemberId(reasonId);

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const previousResult = await client.query(
      `SELECT id, label, is_active, created_by, created_at, updated_by, updated_at
       FROM shares_withdrawal_reasons
       WHERE id = $1
       FOR UPDATE`,
      [reasonId]
    );
    const previous = previousResult.rows[0];
    if (!previous) throw createError("Shares withdrawal reason not found.", 404);

    const usageResult = await client.query(
      `SELECT EXISTS (
         SELECT 1
         FROM shares_withdrawal_requests
         WHERE reason_option_id = $1
       ) AS is_used`,
      [reasonId]
    );
    if (usageResult.rows[0].is_used) {
      throw createError(
        "This withdrawal reason is used by existing requests and cannot be deleted. Deactivate it instead.",
        409
      );
    }

    await client.query(
      `DELETE FROM shares_withdrawal_reasons
       WHERE id = $1`,
      [reasonId]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, old_values)
       VALUES ($1, 'shares_withdrawal_reason_deleted', 'shares_withdrawal_reason', $2, $3::jsonb)`,
      [userId, reasonId, JSON.stringify(previous)]
    );
    await client.query("COMMIT");
    return previous;
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23503") {
      throw createError(
        "This withdrawal reason is used by existing requests and cannot be deleted. Deactivate it instead.",
        409
      );
    }
    throw error;
  } finally {
    client.release();
  }
}

async function getStatement(memberUserId) {
  validateMemberId(memberUserId);
  const result = await query(
    `SELECT u.id AS member_user_id, u.full_name AS member_name, u.phone,
            COALESCE(SUM(l.amount) FILTER (WHERE l.entry_type = 'deposit'), 0)::numeric(12,2)
              AS total_shares_money,
            COALESCE(SUM(l.amount) FILTER (WHERE l.entry_type = 'withdrawal'), 0)::numeric(12,2)
              AS total_withdrawn,
            COALESCE(SUM(CASE WHEN l.entry_type = 'deposit' THEN l.amount ELSE -l.amount END), 0)::numeric(12,2)
              AS current_balance,
            GREATEST(
              COALESCE(SUM(CASE WHEN l.entry_type = 'deposit' THEN l.amount ELSE -l.amount END), 0)
              - COALESCE((
                SELECT SUM(r.requested_amount)
                FROM shares_withdrawal_requests r
                WHERE r.member_user_id = u.id AND r.status = 'approved'
              ), 0),
              0
            )::numeric(12,2) AS available_balance,
            COALESCE(
              json_agg(json_build_object(
                'id', l.id,
                'entry_type', l.entry_type,
                'amount', l.amount,
                'payment_method', l.payment_method,
                'balance_before', l.balance_before,
                'balance_after', l.balance_after,
                'reference', l.reference,
                'mpesa_reference', l.mpesa_reference,
                'notes', l.notes,
                'created_at', l.created_at,
                'recorded_by_name', recorder.full_name
              ) ORDER BY l.created_at DESC) FILTER (WHERE l.id IS NOT NULL),
              '[]'::json
            ) AS transactions
     FROM users u
     LEFT JOIN shares_ledger_entries l ON l.member_user_id = u.id
     LEFT JOIN users recorder ON recorder.id = l.recorded_by
     WHERE u.id = $1
       AND LOWER(TRIM(u.role)) IN ('member', 'chairperson', 'secretary', 'treasurer')
       AND LOWER(TRIM(u.account_status)) = 'approved'
       AND u.deleted_at IS NULL
     GROUP BY u.id`,
    [memberUserId]
  );
  return result.rows[0] || null;
}

async function listAllTransactions({ limit, offset }) {
  const [transactionsResult, countResult] = await Promise.all([
    query(
      `SELECT l.id, m.full_name AS member_name, l.entry_type, l.amount,
              l.balance_before, l.balance_after, l.reference, l.mpesa_reference, l.notes,
              l.payment_method, l.created_at, recorder.full_name AS recorded_by_name
       FROM shares_ledger_entries l
       JOIN users m ON m.id = l.member_user_id
       LEFT JOIN users recorder ON recorder.id = l.recorded_by
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    ),
    query(`SELECT COUNT(*)::int AS total FROM shares_ledger_entries`),
  ]);
  return {
    transactions: transactionsResult.rows,
    total: countResult.rows[0].total,
  };
}

async function listWithdrawalRequests({ role, userId }) {
  const result = await query(
    `SELECT r.*, m.full_name AS member_name,
            reviewer.full_name AS reviewer_name,
            processor.full_name AS processor_name,
            payout.payment_method AS withdrawal_payment_method
     FROM shares_withdrawal_requests r
     JOIN users m ON m.id = r.member_user_id
     LEFT JOIN users reviewer ON reviewer.id = r.reviewed_by
     LEFT JOIN users processor ON processor.id = r.completed_by
     LEFT JOIN shares_ledger_entries payout ON payout.withdrawal_request_id = r.id
     WHERE ($1 = ANY($2::text[]) OR r.member_user_id = $3)
     ORDER BY r.requested_at DESC`,
    [role, OFFICIAL_ROLES, userId]
  );
  return result.rows;
}

module.exports = {
  recordDeposit,
  requestWithdrawal,
  decideWithdrawal,
  completeWithdrawal,
  getStatement,
  listAllTransactions,
  listWithdrawalRequests,
  listWithdrawalReasons,
  addWithdrawalReason,
  setWithdrawalReasonActive,
  deleteWithdrawalReason,
};
