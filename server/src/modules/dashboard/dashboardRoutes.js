
const express = require("express");
const { query } = require("../../config/database");
const { requireAuth, requireRole } = require("../../shared/middleware/auth");

const router = express.Router();

router.use(requireAuth);

const canViewDashboard = requireRole([
  "member",
  "treasurer",
  "chairperson",
  "secretary",
]);

// GET /api/dashboard/overview
// Members and secretaries receive their own financial activity. Treasurers
// and chairpersons receive the full group activity.
router.get("/overview", canViewDashboard, async (req, res, next) => {
  try {
    const userId = req.session.user.id;
    const role = String(req.session.user.role || "").toLowerCase();
    const [activitySummaryResult, withdrawalTotalsResult] = await Promise.all([
      query(
        `WITH activity AS (
           SELECT 'Welfare contribution'::text AS activity_type,
                  amount, paid_at AS occurred_at,
                  member_user_id AS activity_member_id
           FROM welfare_transactions
           UNION ALL
           SELECT 'Welfare withdrawal'::text,
                  requested_amount,
                  COALESCE(executed_at, requested_at),
                  affected_member_id
           FROM welfare_withdrawal_requests
           UNION ALL
           SELECT 'Fine payment'::text,
                  amount, payment_date, member_id
           FROM fine_payments
           UNION ALL
           SELECT 'Fine withdrawal'::text,
                  amount, COALESCE(completed_at, initiated_at),
                  NULL::uuid
           FROM fine_withdrawals
         )
         SELECT activity_type,
                COUNT(*)::int AS record_count,
                COALESCE(SUM(amount), 0)::NUMERIC(14,2) AS total_amount,
                MAX(occurred_at) AS latest_at
         FROM activity
         WHERE $1::boolean = FALSE OR activity_member_id = $2
         GROUP BY activity_type
         ORDER BY activity_type`,
      [role === "member" || role === "secretary", userId]
      ),
      query(
        `WITH welfare AS (
           SELECT COALESCE(SUM(requested_amount), 0)::NUMERIC(14,2) AS amount
           FROM welfare_withdrawal_requests
           WHERE status = 'executed'
         ),
         fines AS (
           SELECT COALESCE(SUM(amount), 0)::NUMERIC(14,2) AS amount
           FROM fine_withdrawals
           WHERE status = 'completed'
         )
         SELECT welfare.amount AS welfare_withdrawn,
                fines.amount AS fines_withdrawn,
                (welfare.amount + fines.amount)::NUMERIC(14,2) AS total_withdrawn
         FROM welfare CROSS JOIN fines`
      ),
    ]);

    if (role === "member" || role === "secretary") {
      const result = await query(
        `SELECT
           COUNT(*) FILTER (
             WHERE status = 'active'
           )::int AS active_transaction_count,

           COALESCE(
             SUM(amount) FILTER (
               WHERE status = 'active'
             ), 0
           ) AS total_contributions,

           COUNT(*) FILTER (
             WHERE status = 'reversed'
           )::int AS reversed_transaction_count,

           COALESCE(
             SUM(amount) FILTER (
               WHERE status = 'reversed'
             ), 0
           ) AS reversed_contributions,

           MAX(paid_at) FILTER (
             WHERE status = 'active'
           ) AS last_contribution_at,

           (
             SELECT COALESCE(SUM(amount), 0)
             FROM transactions
             WHERE status = 'active'
           ) AS collective_total_contributions,

           (
             SELECT COUNT(*)::int
             FROM welfare_withdrawal_requests
             WHERE status = 'pending'
           ) AS pending_welfare_withdrawals,

           (
             SELECT COUNT(*)::int
             FROM users
             WHERE LOWER(TRIM(role)) IN ('member', 'chairperson', 'secretary', 'treasurer')
               AND account_status = 'approved'
               AND deleted_at IS NULL
           ) AS approved_members

         FROM transactions
         WHERE member_user_id = $1`,
        [userId]
      );

      return res.status(200).json({
        success: true,
        dashboard: {
          role,
          members: {
            approved_members: result.rows[0].approved_members,
          },
          activitySummary: activitySummaryResult.rows,
          withdrawals: withdrawalTotalsResult.rows[0],
          ...result.rows[0],
        },
      });
    }

    const [transactionResult, memberResult] = await Promise.all([
      query(
        `SELECT
           COUNT(*) FILTER (
             WHERE status = 'active'
           )::int AS active_transaction_count,

           COALESCE(
             SUM(amount) FILTER (
               WHERE status = 'active'
             ), 0
           ) AS total_contributions,

           COUNT(*) FILTER (
             WHERE status = 'reversed'
           )::int AS reversed_transaction_count,

           COALESCE(
             SUM(amount) FILTER (
               WHERE status = 'reversed'
             ), 0
           ) AS reversed_contributions,

           COUNT(DISTINCT member_user_id) FILTER (
             WHERE status = 'active'
               AND member_user_id IS NOT NULL
           )::int AS contributing_member_count,

           MAX(paid_at) FILTER (
             WHERE status = 'active'
           ) AS last_contribution_at

         FROM transactions`
      ),

      query(
        `SELECT
           COUNT(*) FILTER (
             WHERE account_status = 'approved'
           )::int AS approved_members,

           COUNT(*) FILTER (
             WHERE account_status = 'pending'
           )::int AS pending_members,

           COUNT(*) FILTER (
             WHERE account_status = 'rejected'
           )::int AS rejected_members,

           COUNT(*) FILTER (
             WHERE account_status = 'disabled'
           )::int AS disabled_members

         FROM users
         WHERE LOWER(TRIM(role)) IN ('member', 'chairperson', 'secretary', 'treasurer')
           AND deleted_at IS NULL`
      ),
    ]);

    return res.status(200).json({
      success: true,
      dashboard: {
        role,
        activitySummary: activitySummaryResult.rows,
        withdrawals: withdrawalTotalsResult.rows[0],
        contributions: transactionResult.rows[0],
        members: memberResult.rows[0],
      },
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
