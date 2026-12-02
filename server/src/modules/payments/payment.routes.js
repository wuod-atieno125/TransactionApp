const express = require("express");
const { requireAuth, requireRole } = require("../../shared/middleware/auth");
const controller = require("./payment.controller");

const router = express.Router();

router.post("/daraja/callback", controller.callback);
router.use(requireAuth);

router.get("/availability", requireRole("member", "treasurer"), controller.availability);
router.get("/readiness", requireRole("technical_admin"), controller.readiness);
router.post("/stk", requireRole("member", "treasurer"), controller.initiate);
router.get("/requests", requireRole("member", "treasurer", "chairperson"), controller.requests);
router.post("/requests/:id/investigate", requireRole("treasurer"), controller.investigate);
router.get("/reconciliation", requireRole("treasurer", "chairperson"), controller.reconciliation);
router.post(
  "/reconciliation/:id/resolve",
  requireRole("treasurer", "chairperson"),
  controller.resolveException
);

module.exports = router;
