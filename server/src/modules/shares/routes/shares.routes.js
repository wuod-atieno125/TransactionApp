const express = require("express");
const { requireAuth, requireRole } = require("../../../shared/middleware/auth");
const controller = require("../controllers/shares.controller");

const router = express.Router();
router.use(requireAuth);

router.get(
  "/members/:memberId/statement",
  requireRole("member", "treasurer", "secretary"),
  controller.statement
);
router.get(
  "/transactions",
  requireRole("chairperson"),
  controller.allTransactions
);
router.get(
  "/withdrawal-requests",
  requireRole("member", "treasurer", "chairperson", "secretary"),
  controller.requests
);
router.get(
  "/withdrawal-reasons",
  requireRole("member", "treasurer", "chairperson", "secretary"),
  controller.withdrawalReasons
);
router.post(
  "/withdrawal-reasons",
  requireRole("chairperson"),
  controller.addWithdrawalReason
);
router.patch(
  "/withdrawal-reasons/:id",
  requireRole("chairperson"),
  controller.setWithdrawalReasonActive
);
router.delete(
  "/withdrawal-reasons/:id",
  requireRole("chairperson"),
  controller.deleteWithdrawalReason
);
router.post("/deposits", requireRole("treasurer"), controller.recordDeposit);
router.post("/withdrawal-requests", requireRole("member"), controller.requestWithdrawal);
router.patch(
  "/withdrawal-requests/:id/decision",
  requireRole("chairperson"),
  controller.decideWithdrawal
);
router.post(
  "/withdrawal-requests/:id/complete",
  requireRole("treasurer"),
  controller.completeWithdrawal
);

module.exports = router;
