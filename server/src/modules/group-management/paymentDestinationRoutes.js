"use strict";

const express = require("express");
const { query, getClient } = require("../../config/database");
const { requireAuth, requireRole } = require("../../shared/middleware/auth");

const router = express.Router();
router.use(requireAuth);

const canView = requireRole(["member", "treasurer", "chairperson"]);
const canUpdate = requireRole("treasurer");

// GET /api/payment-destination
router.get("/", canView, async (req, res, next) => {
  try {
    const result = await query(
      `SELECT payment_number AS "paymentNumber",
              till_number AS "tillNumber",
              paybill_number AS "paybillNumber",
              updated_at AS "updatedAt"
       FROM group_payment_destination
       WHERE id = TRUE`
    );

    return res.status(200).json({
      success: true,
      paymentDestination: result.rows[0] || null,
    });
  } catch (error) {
    return next(error);
  }
});

// PUT /api/payment-destination — the treasurer maintains the group's payment channels.
router.put("/", canUpdate, async (req, res, next) => {
  const normalize = value => typeof value === "string"
    ? value.replace(/[\s-]/g, "")
    : "";
  const hasChannelFields = ["tillNumber", "paybillNumber"].some(field =>
    Object.prototype.hasOwnProperty.call(req.body || {}, field)
  );
  const hasLegacyField = Object.prototype.hasOwnProperty.call(req.body || {}, "paymentNumber");
  const isLegacyUpdate = !hasChannelFields && hasLegacyField;
  const tillNumber = normalize(req.body?.tillNumber);
  const paybillNumber = normalize(req.body?.paybillNumber);
  const legacyPaymentNumber = normalize(req.body?.paymentNumber);

  if (
    (req.body?.tillNumber != null && typeof req.body.tillNumber !== "string") ||
    (req.body?.paybillNumber != null && typeof req.body.paybillNumber !== "string") ||
    (req.body?.paymentNumber != null && typeof req.body.paymentNumber !== "string")
  ) {
    return res.status(400).json({
      success: false,
      message: "Payment numbers must be text.",
    });
  }

  if (hasChannelFields && hasLegacyField) {
    return res.status(400).json({
      success: false,
      message: "Submit either Till/Paybill numbers or a legacy payment number.",
    });
  }

  const submittedNumbers = isLegacyUpdate
    ? [legacyPaymentNumber]
    : [tillNumber, paybillNumber];

  if (!submittedNumbers.some(Boolean)) {
    return res.status(400).json({
      success: false,
      message: isLegacyUpdate
        ? "Enter a payment number containing 5 to 20 digits."
        : "Enter at least one Till or Paybill number.",
    });
  }

  if (submittedNumbers.some(number => number && !/^\d{5,20}$/.test(number))) {
    return res.status(400).json({
      success: false,
      message: isLegacyUpdate
        ? "Enter a payment number containing 5 to 20 digits."
        : "Till and Paybill numbers must each contain 5 to 20 digits.",
    });
  }

  const actorId = req.session.user.id;
  let client;

  try {
    client = await getClient();
    await client.query("BEGIN");

    const previousResult = await client.query(
      `SELECT payment_number AS "paymentNumber",
              till_number AS "tillNumber",
              paybill_number AS "paybillNumber",
              updated_at AS "updatedAt"
       FROM group_payment_destination
       WHERE id = TRUE
       FOR UPDATE`
    );
    const previous = previousResult.rows[0] || null;

    const result = isLegacyUpdate
      ? await client.query(
        `INSERT INTO group_payment_destination (id, payment_number, updated_by, updated_at)
         VALUES (TRUE, $1, $2, NOW())
         ON CONFLICT (id) DO UPDATE SET
           payment_number = EXCLUDED.payment_number,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()
         RETURNING payment_number AS "paymentNumber",
                   till_number AS "tillNumber",
                   paybill_number AS "paybillNumber",
                   updated_at AS "updatedAt"`,
        [legacyPaymentNumber, actorId]
      )
      : await client.query(
        `INSERT INTO group_payment_destination (
           id, payment_number, till_number, paybill_number, updated_by, updated_at
         )
         VALUES (TRUE, COALESCE($1, $2), $1, $2, $3, NOW())
         ON CONFLICT (id) DO UPDATE SET
           till_number = EXCLUDED.till_number,
           paybill_number = EXCLUDED.paybill_number,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()
         RETURNING payment_number AS "paymentNumber",
                   till_number AS "tillNumber",
                   paybill_number AS "paybillNumber",
                   updated_at AS "updatedAt"`,
        [tillNumber || null, paybillNumber || null, actorId]
      );
    const paymentDestination = result.rows[0];

    await client.query(
      `INSERT INTO audit_logs (
         actor_user_id, action, target_type, old_values, new_values
       ) VALUES ($1, $2, $3, $4::jsonb, $5::jsonb)`,
      [
        actorId,
        previous ? "group_payment_destination_updated" : "group_payment_destination_created",
        "group_payment_destination",
        JSON.stringify(previous),
        JSON.stringify(isLegacyUpdate
          ? { paymentNumber: legacyPaymentNumber }
          : { tillNumber: tillNumber || null, paybillNumber: paybillNumber || null }),
      ]
    );

    await client.query("COMMIT");
    return res.status(previous ? 200 : 201).json({
      success: true,
      message: isLegacyUpdate
        ? "Group payment number saved."
        : "Group Till and Paybill numbers saved.",
      paymentDestination,
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    return next(error);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;
