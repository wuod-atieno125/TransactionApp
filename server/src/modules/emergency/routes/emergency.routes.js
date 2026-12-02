const express = require("express");
const { requireAuth, requireRole } = require("../../../shared/middleware/auth");
const controller = require("../controllers/emergency.controller");

const router = express.Router();
router.use(requireAuth);

router.get("/", requireRole("member", "treasurer", "chairperson", "secretary"), controller.list);
router.post("/", requireRole("chairperson"), controller.create);
router.patch("/:id/activate", requireRole("chairperson"), controller.activate);
router.patch("/:id/required-amount", requireRole("chairperson"), controller.updateRequired);
router.patch("/:id/status", requireRole("chairperson"), controller.close);
router.post("/:id/payments", requireRole("treasurer"), controller.record);
router.get("/:id/payments", requireRole("member", "treasurer", "chairperson", "secretary"), controller.payments);
router.patch("/payments/:paymentId", requireRole("treasurer"), controller.correct);

module.exports = router;
