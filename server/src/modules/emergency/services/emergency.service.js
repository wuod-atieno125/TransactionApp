const { getClient, query } = require("../../../config/database");

const MEMBER_ROLES = ["member", "chairperson", "secretary", "treasurer"];

function createError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function validateUuid(value, field = "ID") {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || "")) {
    throw createError(`${field} must be a valid UUID.`);
  }
}

function validateAmount(value, field = "Amount") {
  if ((typeof value !== "string" && typeof value !== "number") ||
      !/^\d{1,10}(\.\d{1,2})?$/.test(String(value).trim()) ||
      Number(value) <= 0) {
    throw createError(`${field} must be a positive amount with no more than two decimal places.`);
  }
  return Number(value).toFixed(2);
}

function validateText(value, field, maxLength, required = true) {
  if (typeof value !== "string" || (required && value.trim().length < 3) ||
      value.trim().length > maxLength) {
    throw createError(`${field} must be ${required ? "between 3 and " : "no more than "}${maxLength} characters.`);
  }
  return value.trim();
}

function validatePaymentMethod(value) {
  const method = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!["cash", "mpesa"].includes(method)) {
    throw createError("Select Cash or M-Pesa as the payment method.");
  }
  return method;
}

async function approvedMemberCount() {
  const result = await query(
    `SELECT COUNT(*)::int AS count
     FROM users
     WHERE LOWER(TRIM(role)) = ANY($1)
       AND LOWER(TRIM(account_status)) = 'approved'
       AND deleted_at IS NULL`,
    [MEMBER_ROLES]
  );
  return result.rows[0].count;
}

async function createCampaign({ title, purpose, requiredAmount, deadline, userId }) {
  const normalizedTitle = validateText(title, "Emergency title", 160);
  const normalizedPurpose = validateText(purpose, "Emergency purpose", 1000);
  const normalizedAmount = validateAmount(requiredAmount, "Required contribution");
  let normalizedDeadline = null;
  if (deadline) {
    if (typeof deadline !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
      throw createError("Contribution deadline must be a valid date.");
    }
  normalizedDeadline = `${deadline}T23:59:59Z`;
  }
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `INSERT INTO emergency_campaigns
       (title, purpose, required_amount, deadline,
        status, responsible_official_id, created_by)
       VALUES ($1, $2, $3, $4, 'draft', $5, $5)
       RETURNING *`,
      [normalizedTitle, normalizedPurpose, normalizedAmount, normalizedDeadline, userId]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, new_values)
       VALUES ($1, 'emergency_campaign_created', 'emergency_campaign', $2, $3::jsonb)`,
      [userId, result.rows[0].id, JSON.stringify(result.rows[0])]
    );
    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function updateRequiredAmount({ campaignId, requiredAmount, userId }) {
  validateUuid(campaignId, "Emergency campaign ID");
  const normalizedAmount = validateAmount(requiredAmount, "Required contribution");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const previous = await client.query(
      `SELECT * FROM emergency_campaigns WHERE id = $1 FOR UPDATE`,
      [campaignId]
    );
    if (!previous.rowCount) throw createError("Emergency campaign not found.", 404);
    const campaign = previous.rows[0];
    if (campaign.status === "closed") throw createError("A closed emergency cannot be changed.", 409);
    if (Number(campaign.required_amount) === Number(normalizedAmount)) {
      await client.query("COMMIT");
      return campaign;
    }
    const updated = await client.query(
      `UPDATE emergency_campaigns
       SET required_amount = $1, updated_by = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [normalizedAmount, userId, campaignId]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, old_values, new_values)
       VALUES ($1, 'emergency_required_amount_changed', 'emergency_campaign', $2, $3::jsonb, $4::jsonb)`,
      [userId, campaignId, JSON.stringify(campaign), JSON.stringify(updated.rows[0])]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       SELECT id, 'emergency_required_amount_changed', 'Emergency contribution amount changed',
              $1
       FROM users
       WHERE LOWER(TRIM(role)) = ANY($2)
         AND LOWER(TRIM(account_status)) = 'approved'
         AND deleted_at IS NULL`,
      [
        `${campaign.title}: the required contribution is now KSh ${normalizedAmount}.`,
        MEMBER_ROLES,
      ]
    );
    await client.query("COMMIT");
    return updated.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function activateCampaign({ campaignId, userId }) {
  validateUuid(campaignId, "Emergency campaign ID");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const previous = await client.query(
      `SELECT * FROM emergency_campaigns WHERE id = $1 FOR UPDATE`,
      [campaignId]
    );
    if (!previous.rowCount) throw createError("Emergency campaign not found.", 404);
    if (previous.rows[0].status !== "draft") throw createError("Only a draft emergency can be activated.", 409);
    const updated = await client.query(
      `UPDATE emergency_campaigns
       SET status = 'active', announced_at = NOW(), updated_by = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [userId, campaignId]
    );
    const campaign = updated.rows[0];
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, old_values, new_values)
       VALUES ($1, 'emergency_campaign_activated', 'emergency_campaign', $2, $3::jsonb, $4::jsonb)`,
      [userId, campaignId, JSON.stringify(previous.rows[0]), JSON.stringify(campaign)]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       SELECT id, 'emergency_announced', 'Emergency contribution announced',
              $1
       FROM users
       WHERE LOWER(TRIM(role)) = ANY($2)
         AND LOWER(TRIM(account_status)) = 'approved'
         AND deleted_at IS NULL`,
      [
        `${campaign.title} requires a contribution of KSh ${campaign.required_amount}. Purpose: ${campaign.purpose}`,
        MEMBER_ROLES,
      ]
    );
    await client.query("COMMIT");
    return campaign;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function recordContribution({ campaignId, memberUserId, amount, paymentMethod, mpesaReference, notes, userId }) {
  validateUuid(campaignId, "Emergency campaign ID");
  validateUuid(memberUserId, "Member user ID");
  const normalizedAmount = validateAmount(amount);
  const normalizedMethod = validatePaymentMethod(paymentMethod);
  const normalizedReference = typeof mpesaReference === "string" ? mpesaReference.trim() || null : null;
  if (normalizedMethod === "mpesa" && !normalizedReference) {
    throw createError("M-Pesa reference is required for an M-Pesa payment.");
  }
  if (normalizedReference && normalizedReference.length > 100) throw createError("M-Pesa reference cannot exceed 100 characters.");
  if (notes !== undefined && notes !== null && typeof notes !== "string") throw createError("Notes must be text.");
  const normalizedNotes = typeof notes === "string" ? notes.trim() || null : null;

  const client = await getClient();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(284734)");
    const campaignResult = await client.query(
      `SELECT * FROM emergency_campaigns WHERE id = $1 FOR UPDATE`,
      [campaignId]
    );
    if (!campaignResult.rowCount) throw createError("Emergency campaign not found.", 404);
    if (campaignResult.rows[0].status !== "active") throw createError("Payments can only be recorded for active emergencies.", 409);
    const memberResult = await client.query(
      `SELECT id, full_name FROM users
       WHERE id = $1
         AND LOWER(TRIM(role)) = ANY($2)
         AND LOWER(TRIM(account_status)) = 'approved'
         AND deleted_at IS NULL
       FOR UPDATE`,
      [memberUserId, MEMBER_ROLES]
    );
    if (!memberResult.rowCount) throw createError("Approved member account not found.", 404);
    const campaign = campaignResult.rows[0];
    const result = await client.query(
      `INSERT INTO emergency_contributions
       (campaign_id, member_user_id, amount, required_amount_at_time,
        payment_method, mpesa_reference, recorded_by, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [campaignId, memberUserId, normalizedAmount, campaign.required_amount,
       normalizedMethod, normalizedReference, userId, normalizedNotes]
    );
    if (!result.rowCount) {
      const exception = normalizedReference
       ? await client.query(
         `SELECT id, exception_type
          FROM payment_reconciliation_exceptions
          WHERE fund_type = 'emergency'
            AND normalized_mpesa_reference =
                UPPER(REGEXP_REPLACE($1, '[^[:alnum:]]', '', 'g'))
            AND status = 'open'
            AND details -> 'attempted' ->> 'recorded_by' = $2
          ORDER BY created_at DESC
          LIMIT 1`,
         [normalizedReference, userId]
       )
       : { rows: [] };
      await client.query("COMMIT");
      return {
       reconciliationRequired: true,
       exceptionId: exception.rows[0]?.id || null,
       exceptionType: exception.rows[0]?.exception_type || "duplicate_mpesa_reference",
      };
    }
    const payment = result.rows[0];
    const statusResult = await client.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric(12,2) AS total
       FROM emergency_contributions WHERE campaign_id = $1 AND member_user_id = $2`,
      [campaignId, memberUserId]
    );
    const total = Number(statusResult.rows[0].total);
    const status = total >= Number(campaign.required_amount)
      ? (total > Number(campaign.required_amount) ? "fulfilled_with_extra" : "fulfilled")
      : "outstanding";
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, new_values)
       VALUES ($1, 'emergency_payment_recorded', 'emergency_contribution', $2, $3::jsonb)`,
      [userId, payment.id, JSON.stringify({ ...payment, member_status: status })]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       VALUES ($1, 'emergency_payment_recorded', 'Emergency contribution recorded', $2),
              ($1, 'emergency_status_changed', 'Emergency contribution status changed', $3)`,
      [
        memberUserId,
        `${campaign.title}: KSh ${normalizedAmount} was recorded as ${normalizedMethod === "cash" ? "Cash" : "M-Pesa"}.`,
        `Your ${campaign.title} contribution status is ${status.replaceAll("_", " ")}. Total recorded: KSh ${total.toFixed(2)}.`,
      ]
    );
    await client.query("COMMIT");
    return payment;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function correctContribution({ contributionId, amount, paymentMethod, mpesaReference, reason, userId }) {
  validateUuid(contributionId, "Emergency contribution ID");
  const normalizedAmount = validateAmount(amount);
  const normalizedMethod = validatePaymentMethod(paymentMethod);
  const normalizedReason = validateText(reason, "Correction reason", 1000);
  const normalizedReference = typeof mpesaReference === "string" ? mpesaReference.trim() || null : null;
  if (normalizedMethod === "mpesa" && !normalizedReference) throw createError("M-Pesa reference is required for M-Pesa.");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const previous = await client.query(
      `SELECT * FROM emergency_contributions WHERE id = $1 FOR UPDATE`,
      [contributionId]
    );
    if (!previous.rowCount) throw createError("Emergency contribution not found.", 404);
    if (previous.rows[0].payment_origin === "daraja") {
      throw createError("STK-originated payments cannot be corrected through the GCMS manual correction workflow.", 409);
    }
    const corrected = await client.query(
      `UPDATE emergency_contributions
       SET amount = $1, payment_method = $2, mpesa_reference = $3,
           corrected_at = NOW(), corrected_by = $4, correction_reason = $5
       WHERE id = $6
       RETURNING *`,
      [normalizedAmount, normalizedMethod, normalizedReference, userId, normalizedReason, contributionId]
    );
    if (!corrected.rowCount) {
      const exception = normalizedReference
        ? await client.query(
          `SELECT id, exception_type
           FROM payment_reconciliation_exceptions
           WHERE fund_type = 'emergency'
             AND normalized_mpesa_reference =
                 UPPER(REGEXP_REPLACE($1, '[^[:alnum:]]', '', 'g'))
             AND status = 'open'
           ORDER BY created_at DESC
           LIMIT 1`,
          [normalizedReference]
        )
        : { rows: [] };
      await client.query("COMMIT");
      return {
        reconciliationRequired: true,
        exceptionId: exception.rows[0]?.id || null,
        exceptionType: exception.rows[0]?.exception_type || "duplicate_mpesa_reference",
      };
    }
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, old_values, new_values)
       VALUES ($1, 'emergency_contribution_corrected', 'emergency_contribution', $2, $3::jsonb, $4::jsonb)`,
      [userId, contributionId, JSON.stringify(previous.rows[0]), JSON.stringify(corrected.rows[0])]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       VALUES ($1, 'emergency_contribution_corrected', 'Emergency payment corrected', $2)`,
      [
        previous.rows[0].member_user_id,
        `A recorded emergency contribution was corrected to KSh ${normalizedAmount}. Reason: ${normalizedReason}`,
      ]
    );
    await client.query("COMMIT");
    return corrected.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function closeCampaign({ campaignId, status, userId }) {
  validateUuid(campaignId, "Emergency campaign ID");
  if (!["completed", "closed"].includes(status)) throw createError("Status must be completed or closed.");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const previous = await client.query(
      `SELECT * FROM emergency_campaigns WHERE id = $1 FOR UPDATE`,
      [campaignId]
    );
    if (!previous.rowCount) throw createError("Emergency campaign not found.", 404);
    const campaign = previous.rows[0];
    const updated = await client.query(
      `UPDATE emergency_campaigns
       SET status = $1,
           closed_by = CASE WHEN $1 = 'closed' THEN $2 ELSE closed_by END,
           closed_at = CASE WHEN $1 = 'closed' THEN NOW() ELSE closed_at END,
           updated_by = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [status, userId, campaignId]
    );
    await client.query(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, old_values, new_values)
       VALUES ($1, 'emergency_status_changed', 'emergency_campaign', $2, $3::jsonb, $4::jsonb)`,
      [userId, campaignId, JSON.stringify(campaign), JSON.stringify(updated.rows[0])]
    );
    await client.query(
      `INSERT INTO notifications (recipient_user_id, event_type, title, message)
       SELECT id, 'emergency_status_changed', 'Emergency campaign status changed',
              $1
       FROM users
       WHERE LOWER(TRIM(role)) = ANY($2)
         AND LOWER(TRIM(account_status)) = 'approved'
         AND deleted_at IS NULL`,
      [`${campaign.title} is now ${status}.`, MEMBER_ROLES]
    );
    await client.query("COMMIT");
    return updated.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function getCampaigns({ role, userId }) {
  const memberCount = await approvedMemberCount();
  const campaigns = await query(
    `SELECT c.*, creator.full_name AS responsible_name
     FROM emergency_campaigns c
     LEFT JOIN users creator ON creator.id = c.responsible_official_id
     ORDER BY c.created_at DESC`,
  );
  for (const campaign of campaigns.rows) {
    const totals = await query(
      `SELECT COALESCE(SUM(amount), 0)::numeric(12,2) AS collected
       FROM emergency_contributions WHERE campaign_id = $1`,
      [campaign.id]
    );
    const memberTotals = await query(
      `SELECT member_user_id, SUM(amount)::numeric(12,2) AS contributed
       FROM emergency_contributions
       WHERE campaign_id = $1
       GROUP BY member_user_id`,
      [campaign.id]
    );
    const required = Number(campaign.required_amount);
    const collected = Number(totals.rows[0].collected);
    const expected = memberCount * required;
    const fulfilledCount = memberTotals.rows.filter(row => Number(row.contributed) >= required).length;
    const notFulfilledCount = memberCount - fulfilledCount;
    const outstanding = Math.max(expected - collected, 0);
    const extra = memberTotals.rows.reduce(
      (sum, row) => sum + Math.max(Number(row.contributed) - required, 0),
      0
    );
    campaign.dashboard = {
      member_count: memberCount,
      total_expected: expected.toFixed(2),
      total_collected: collected.toFixed(2),
      paid_count: fulfilledCount,
      not_paid_count: notFulfilledCount,
      outstanding_amount: outstanding.toFixed(2),
      voluntary_extra: extra.toFixed(2),
      progress_percent: expected > 0 ? Math.min((collected / expected) * 100, 100).toFixed(1) : "0.0",
    };
    if (role === "member") {
      const own = await query(
        `SELECT COALESCE(SUM(amount), 0)::numeric(12,2) AS contributed
         FROM emergency_contributions
         WHERE campaign_id = $1 AND member_user_id = $2`,
        [campaign.id, userId]
      );
      const contributed = Number(own.rows[0].contributed);
      campaign.my_status = contributed >= required
        ? (contributed > required ? "fulfilled_with_extra" : "fulfilled")
        : contributed > 0 ? "outstanding" : "not_paid";
      campaign.my_contribution = own.rows[0].contributed;
      campaign.my_extra = Math.max(contributed - required, 0).toFixed(2);
      campaign.my_outstanding = Math.max(required - contributed, 0).toFixed(2);
    }
  }
  return campaigns.rows;
}

async function getPayments(campaignId, role, userId) {
  validateUuid(campaignId, "Emergency campaign ID");
  const result = await query(
    `SELECT p.*, m.full_name AS member_name, recorder.full_name AS recorded_by_name,
            corrector.full_name AS corrected_by_name
     FROM emergency_contributions p
     JOIN users m ON m.id = p.member_user_id
     LEFT JOIN users recorder ON recorder.id = p.recorded_by
     LEFT JOIN users corrector ON corrector.id = p.corrected_by
     WHERE p.campaign_id = $1
       AND ($2 = 'member' AND p.member_user_id = $3 OR $2 <> 'member')
     ORDER BY p.recorded_at DESC`,
    [campaignId, role, userId]
  );
  return result.rows;
}

module.exports = {
  createCampaign,
  activateCampaign,
  updateRequiredAmount,
  recordContribution,
  correctContribution,
  closeCampaign,
  getCampaigns,
  getPayments,
};
