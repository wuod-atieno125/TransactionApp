const service = require("../services/shares.service");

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
  statement(req, res, next) {
    const currentActor = actor(req);
    if (currentActor.role === "member" && req.params.memberId !== currentActor.userId) {
      return res.status(403).json({
        success: false,
        message: "You may only view your own shares statement.",
      });
    }
    return handle(res, next, async () => {
      const statement = await service.getStatement(req.params.memberId);
      if (!statement) {
        const error = new Error("Member shares record not found.");
        error.statusCode = 404;
        throw error;
      }
      return { statement };
    });
  },
  allTransactions(req, res, next) {
    const parsedLimit = Number.parseInt(req.query.limit, 10);
    const parsedOffset = Number.parseInt(req.query.offset, 10);
    const limit = Math.min(Math.max(parsedLimit || 100, 1), 500);
    const offset = Math.max(parsedOffset || 0, 0);
    return handle(res, next, async () => {
      const { transactions, total } = await service.listAllTransactions({ limit, offset });
      return {
        transactions,
        pagination: {
          limit,
          offset,
          count: transactions.length,
          total,
          hasMore: offset + transactions.length < total,
        },
      };
    });
  },
  requests(req, res, next) {
    const currentActor = actor(req);
    return handle(res, next, async () => ({
      requests: await service.listWithdrawalRequests(currentActor),
    }));
  },
  withdrawalReasons(req, res, next) {
    const currentActor = actor(req);
    return handle(res, next, async () => ({
      reasons: await service.listWithdrawalReasons(currentActor.role),
    }));
  },
  addWithdrawalReason(req, res, next) {
    return handle(res, next, async () => ({
      reason: await service.addWithdrawalReason({
        label: req.body?.label,
        ...actor(req),
      }),
    }), 201);
  },
  setWithdrawalReasonActive(req, res, next) {
    return handle(res, next, async () => ({
      reason: await service.setWithdrawalReasonActive({
        reasonId: req.params.id,
        isActive: req.body?.isActive,
        ...actor(req),
      }),
    }));
  },
  deleteWithdrawalReason(req, res, next) {
    return handle(res, next, async () => ({
      reason: await service.deleteWithdrawalReason({
        reasonId: req.params.id,
        ...actor(req),
      }),
    }));
  },
  async recordDeposit(req, res, next) {
    try {
      const entry = await service.recordDeposit({ ...req.body, ...actor(req) });
      if (entry.reconciliationRequired) {
        return res.status(202).json({
          success: true,
          ...entry,
          message: "The deposit was not posted and is waiting in the reconciliation queue.",
        });
      }
      return res.status(201).json({ success: true, entry });
    } catch (error) {
      return next(error);
    }
  },
  requestWithdrawal(req, res, next) {
    return handle(res, next, async () => ({
      request: await service.requestWithdrawal({ ...req.body, ...actor(req) }),
    }), 201);
  },
  decideWithdrawal(req, res, next) {
    return handle(res, next, async () => ({
      request: await service.decideWithdrawal({
        requestId: req.params.id,
        approved: req.body?.approved,
        decisionNote: req.body?.decisionNote,
        ...actor(req),
      }),
    }));
  },
  completeWithdrawal(req, res, next) {
    return handle(res, next, async () => ({
      request: await service.completeWithdrawal({
        requestId: req.params.id,
        actualWithdrawalDate: req.body?.actualWithdrawalDate,
        reference: req.body?.reference,
        paymentMethod: req.body?.paymentMethod,
        ...actor(req),
      }),
    }));
  },
};
