
import { useCallback, useEffect, useState } from "react";

import {
  getFineWithdrawals,
  getFinePayments,
  initiateFineWithdrawal,
  decideFineWithdrawal,
  executeFineWithdrawal,
} from "../services/fineApi";

import FineWithdrawalForm from "../components/FineWithrawalForm.jsx";
import FineWithdrawalExecutionForm from "../components/FineWithdrawalExecutionForm";
import FineWithdrawalsTable from "../components/FineWithdrawalsTable";
import FineFeedback from "../components/FineFeedback";

export default function FineWithdrawalsPage({ user }) {
  const role = String(user?.role || "").toLowerCase();
  const isTreasurer = role === "treasurer";
  const isChairperson = role === "chairperson";

  const [withdrawals, setWithdrawals] = useState([]);
  const [payments, setPayments] = useState([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [showInitiationForm, setShowInitiationForm] = useState(false);
  const [executionWithdrawal, setExecutionWithdrawal] = useState(null);
  const [confirmingDecision, setConfirmingDecision] = useState(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [executionPayload, setExecutionPayload] = useState(null);
  const [viewingWithdrawal, setViewingWithdrawal] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const withdrawalResponse = await getFineWithdrawals();
      setWithdrawals(withdrawalResponse.data || []);

      if (isTreasurer) {
        const paymentResponse = await getFinePayments();
        setPayments(paymentResponse.data || []);
      } else {
        setPayments([]);
      }
    } catch (err) {
      setError(err.message || "Unable to load fine withdrawals.");
    } finally {
      setLoading(false);
    }
  }, [isTreasurer]);

  useEffect(() => {
    let active = true;

    getFineWithdrawals()
      .then(async (withdrawalResponse) => {
        if (!active) return;
        setWithdrawals(withdrawalResponse.data || []);

        if (isTreasurer) {
          const paymentResponse = await getFinePayments();
          if (active) setPayments(paymentResponse.data || []);
        }
      })
      .catch((err) => {
        if (active) setError(err.message || "Unable to load fine withdrawals.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isTreasurer]);

  const availablePayments = payments.filter(
    (payment) => Number(payment.available_amount) > 0
  );

  async function handleInitiate(formData) {
    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      await initiateFineWithdrawal(formData);
      setShowInitiationForm(false);
      setSuccess("Withdrawal submitted for chairperson approval.");
      setLoading(true);
      await loadData();
    } catch (err) {
      setError(err.message || "Unable to initiate withdrawal.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecision(withdrawal, decision) {
    setRejectionReason("");
    setConfirmingDecision({ withdrawal, decision });
  }

  async function submitDecision() {
    if (!confirmingDecision) return;
    const { withdrawal, decision } = confirmingDecision;
    const reason = rejectionReason.trim();
    if (decision === "reject" && !reason) {
      setError("Enter a reason for rejecting this withdrawal.");
      return;
    }
    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      await decideFineWithdrawal(withdrawal.id, {
        decision,
        rejectionReason: decision === "reject" ? reason : undefined,
      });

      setSuccess(
        decision === "approve"
          ? "Withdrawal approved."
          : "Withdrawal rejected."
      );

      setLoading(true);
      await loadData();
      setConfirmingDecision(null);
    } catch (err) {
      setError(err.message || "Unable to process withdrawal decision.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExecute(executionData) {
    if (!executionWithdrawal) return;
    setExecutionPayload(executionData);
  }

  async function confirmExecute() {
    if (!executionWithdrawal || !executionPayload) return;
    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      await executeFineWithdrawal(
        executionWithdrawal.id,
        executionPayload
      );

      setExecutionPayload(null);
      setSuccess("Withdrawal executed successfully.");
      setLoading(true);
      await loadData();
    } catch (err) {
      setError(err.message || "Unable to execute withdrawal.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleView(withdrawal) {
    setViewingWithdrawal(withdrawal);
  }

  if (!isTreasurer && !isChairperson) {
    return (
      <div className="fine-page">
        <div className="fine-alert fine-alert-error">
          You do not have permission to access fine withdrawals.
        </div>
      </div>
    );
  }

  return (
    <div className="fine-page">
      <div className="fine-page-header">
        <div>
          <h2>Fine Fund Withdrawals</h2>
          <p>
            {isTreasurer
              ? "Submit withdrawal requests and execute approved withdrawals."
              : "Review and approve or reject withdrawal requests."}
          </p>
        </div>

        {isTreasurer && (
          <button
            className="fine-button fine-button-primary"
            onClick={() => setShowInitiationForm((value) => !value)}
            disabled={submitting}
          >
            {showInitiationForm ? "Close form" : "Initiate withdrawal"}
          </button>
        )}
      </div>

      <FineFeedback message={error} type="error" />
      <FineFeedback message={success} type="success" />

      {showInitiationForm && isTreasurer && (
        <FineWithdrawalForm
          onSubmit={handleInitiate}
          onCancel={() => setShowInitiationForm(false)}
          loading={submitting}
        />
      )}

      {executionWithdrawal && isTreasurer && (
        <FineWithdrawalExecutionForm
          withdrawal={executionWithdrawal}
          availablePayments={availablePayments}
          onSubmit={handleExecute}
          onCancel={() => setExecutionWithdrawal(null)}
          loading={submitting}
        />
      )}

      <FineWithdrawalsTable
        withdrawals={withdrawals}
        loading={loading}
        role={role}
        onView={handleView}
        onApprove={(withdrawal) => handleDecision(withdrawal, "approve")}
        onReject={(withdrawal) => handleDecision(withdrawal, "reject")}
        onExecute={(withdrawal) => setExecutionWithdrawal(withdrawal)}
      />

      {confirmingDecision && (
        <div className="in-app-dialog-backdrop">
          <section className="in-app-dialog" role="alertdialog" aria-modal="true" aria-labelledby="fine-decision-title">
            <h2 id="fine-decision-title">{confirmingDecision.decision === "approve" ? "Approve withdrawal?" : "Reject withdrawal?"}</h2>
            <p>
              {confirmingDecision.withdrawal.withdrawal_number} · KES {Number(confirmingDecision.withdrawal.amount).toLocaleString("en-KE", { minimumFractionDigits: 2 })}
            </p>
            {confirmingDecision.decision === "reject" && (
              <label>
                Rejection reason
                <textarea className="fine-textarea" value={rejectionReason} onChange={event => setRejectionReason(event.target.value)} maxLength={1000} required />
              </label>
            )}
            {error && <p className="fine-alert fine-alert-error" role="alert">{error}</p>}
            <div className="in-app-dialog-actions">
              <button type="button" className="fine-button fine-button-secondary" onClick={() => setConfirmingDecision(null)} disabled={submitting}>Cancel</button>
              <button type="button" className="fine-button fine-button-primary" onClick={submitDecision} disabled={submitting || (confirmingDecision.decision === "reject" && !rejectionReason.trim())}>
                {submitting ? "Processing…" : confirmingDecision.decision === "approve" ? "Confirm approval" : "Confirm rejection"}
              </button>
            </div>
          </section>
        </div>
      )}

      {executionPayload && executionWithdrawal && (
        <div className="in-app-dialog-backdrop">
          <section className="in-app-dialog" role="alertdialog" aria-modal="true" aria-labelledby="fine-execution-title">
            <h2 id="fine-execution-title">Confirm withdrawal execution</h2>
            <p>Execute {executionWithdrawal.withdrawal_number} for KES {Number(executionWithdrawal.amount).toLocaleString("en-KE", { minimumFractionDigits: 2 })}?</p>
            {error && <p className="fine-alert fine-alert-error" role="alert">{error}</p>}
            <div className="in-app-dialog-actions">
              <button type="button" className="fine-button fine-button-secondary" onClick={() => setExecutionPayload(null)} disabled={submitting}>Cancel</button>
              <button type="button" className="fine-button fine-button-primary" onClick={confirmExecute} disabled={submitting}>{submitting ? "Executing…" : "Confirm execution"}</button>
            </div>
          </section>
        </div>
      )}

      {viewingWithdrawal && (
        <div className="in-app-dialog-backdrop">
          <section className="in-app-dialog" role="dialog" aria-modal="true" aria-labelledby="fine-details-title">
            <h2 id="fine-details-title">Withdrawal details</h2>
            <dl className="in-app-dialog-details">
              <dt>Withdrawal</dt><dd>{viewingWithdrawal.withdrawal_number}</dd>
              <dt>Amount</dt><dd>{viewingWithdrawal.currency} {viewingWithdrawal.amount}</dd>
              <dt>Purpose</dt><dd>{viewingWithdrawal.purpose}</dd>
              <dt>Status</dt><dd>{viewingWithdrawal.status}</dd>
              <dt>Initiated by</dt><dd>{viewingWithdrawal.initiated_by_name || "—"}</dd>
              <dt>Initiated at</dt><dd>{viewingWithdrawal.initiated_at || "—"}</dd>
              <dt>Approved by</dt><dd>{viewingWithdrawal.approved_by_name || "—"}</dd>
              <dt>Completed at</dt><dd>{viewingWithdrawal.completed_at || "—"}</dd>
              <dt>Payment reference</dt><dd>{viewingWithdrawal.payment_reference || "—"}</dd>
            </dl>
            <div className="in-app-dialog-actions">
              <button type="button" className="fine-button fine-button-secondary" onClick={() => setViewingWithdrawal(null)}>Close</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}