const service = require("../services/emergency.service");

function actor(req) {
  return {
    userId: req.session.user.id,
    role: String(req.session.user.role || "").toLowerCase(),
  };
}

async function handle(res, next, callback, status = 200) {
  try {
    return res.status(status).json({ success: true, ...(await callback()) });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  list(req, res, next) {
    return handle(res, next, async () => ({
      campaigns: await service.getCampaigns(actor(req)),
    }));
  },
  create(req, res, next) {
    return handle(res, next, async () => ({
      campaign: await service.createCampaign({ ...req.body, ...actor(req) }),
    }), 201);
  },
  activate(req, res, next) {
    return handle(res, next, async () => ({
      campaign: await service.activateCampaign({
        campaignId: req.params.id,
        ...actor(req),
      }),
    }));
  },
  updateRequired(req, res, next) {
    return handle(res, next, async () => ({
      campaign: await service.updateRequiredAmount({
        campaignId: req.params.id,
        requiredAmount: req.body?.requiredAmount,
        ...actor(req),
      }),
    }));
  },
  async record(req, res, next) {
    try {
      const payment = await service.recordContribution({
        ...req.body,
        campaignId: req.params.id,
        ...actor(req),
      });
      if (payment.reconciliationRequired) {
        return res.status(202).json({
          success: true,
          ...payment,
          message: "The payment was not posted and is waiting in the reconciliation queue.",
        });
      }
      return res.status(201).json({ success: true, payment });
    } catch (error) {
      return next(error);
    }
  },
  async correct(req, res, next) {
    try {
      const payment = await service.correctContribution({
        ...req.body,
        contributionId: req.params.paymentId,
        ...actor(req),
      });
      if (payment.reconciliationRequired) {
        return res.status(202).json({
          success: true,
          ...payment,
          message: "The correction was not applied and is waiting in the reconciliation queue.",
        });
      }
      return res.status(200).json({ success: true, payment });
    } catch (error) {
      return next(error);
    }
  },
  close(req, res, next) {
    return handle(res, next, async () => ({
      campaign: await service.closeCampaign({
        campaignId: req.params.id,
        status: req.body?.status,
        ...actor(req),
      }),
    }));
  },
  payments(req, res, next) {
    return handle(res, next, async () => ({
      payments: await service.getPayments(req.params.id, actor(req).role, actor(req).userId),
    }));
  },
};
