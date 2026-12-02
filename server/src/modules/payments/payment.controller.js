const service = require("./payment.service");

function actor(req) {
  return {
    userId: req.user.id,
    role: String(req.user.role || "").toLowerCase(),
  };
}

function handle(res, next, callback, status = 200) {
  return Promise.resolve()
    .then(callback)
    .then((result) => res.status(status).json({ success: true, ...result }))
    .catch(next);
}

module.exports = {
  availability(_req, res) {
    const readiness = service.getPublicReadiness();
    return res.status(200).json({
      success: true,
      available: readiness.available,
      message: readiness.available
        ? "STK Push is available."
        : "STK Push is unavailable. Manual Till entry and reconciliation remain available.",
    });
  },
  readiness(_req, res) {
    return res.status(200).json({
      success: true,
      readiness: service.getPublicReadiness(),
    });
  },
  async initiate(req, res, next) {
    try {
      const result = await service.initiate({
        actor: actor(req),
        body: req.body,
      });
      const status = result.existing ? 200 : result.outcomeUnknown ? 202 : 201;
      return res.status(status).json({ success: true, ...result });
    } catch (error) {
      return next(error);
    }
  },
  requests(req, res, next) {
    return handle(res, next, () => service.listRequests({
      actor: actor(req),
      filters: {
        fundType: typeof req.query.fundType === "string" ? req.query.fundType : null,
        fundKey: typeof req.query.fundKey === "string" ? req.query.fundKey : null,
        obligationKey: typeof req.query.obligationKey === "string" ? req.query.obligationKey : null,
      },
    }).then((requests) => ({ requests })));
  },
  investigate(req, res, next) {
    return handle(res, next, () => service.investigate({
      actor: actor(req),
      requestId: req.params.id,
      evidence: req.body?.evidence,
    }));
  },
  callback(req, res, next) {
    return handle(res, next, () => service.receiveCallback(req.body).then(() => ({
      ResultCode: 0,
      ResultDesc: "Accepted",
    })));
  },
  reconciliation(req, res, next) {
    return handle(res, next, () => service.getReconciliationExceptions({
      limit: req.query.limit,
    }).then((exceptions) => ({ exceptions })));
  },
  resolveException(req, res, next) {
    return handle(res, next, () => service.resolveException({
      actor: actor(req),
      exceptionId: req.params.id,
      action: req.body?.action,
      note: req.body?.note,
      memberUserId: req.body?.memberUserId,
    }));
  },
};
