

import FineStatusBadge from "./FineStatusBadge";

function FineRecordsTable({
  records = [],
  loading = false,
  role,
  onView,
  onRecordPayment,
  onSetDueDate,
  onDueDateChange,
  dueDateDrafts = {},
  savingDueDateId = "",
}) {
  const canRecordPayment = role?.toLowerCase() === "treasurer";

  if (loading) {
    return <p className="fine-loading">Loading fine records...</p>;
  }

  return (
    <div className="fine-table-container">
      <table className="fine-table">
        <thead>
          <tr>
            <th>Fine Number</th>
            <th>Member</th>
            <th>Fine Description</th>
            <th>Assessed Amount</th>
            <th>Amount Paid</th>
            <th>Outstanding</th>
            <th>Issue Date</th>
            <th>Payment Due Date</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>

        <tbody>
          {records.length === 0 ? (
            <tr>
              <td colSpan="10" className="fine-empty">
                No fine records found.
              </td>
            </tr>
          ) : (
            records.map((record) => (
              <tr key={record.id}>
                <td>{record.fine_number}</td>
                <td>{record.member_name || "Member"}</td>
                <td>{record.rule_title}</td>

                <td>
                  {record.currency || "KES"}{" "}
                  {Number(record.assessed_amount || 0).toLocaleString()}
                  {Number(record.late_penalty_amount || 0) > 0 && (
                    <small className="fine-late-penalty">Includes 50% late increase</small>
                  )}
                </td>

                <td>
                  {record.currency || "KES"}{" "}
                  {Number(record.amount_paid || 0).toLocaleString()}
                </td>

                <td>
                  {record.currency || "KES"}{" "}
                  {Number(record.outstanding_amount || 0).toLocaleString()}
                </td>

                <td>
                  {record.issued_at
                    ? new Date(record.issued_at).toLocaleDateString()
                    : "—"}
                </td>

                <td>
                  {onSetDueDate && record.status !== "paid" ? (
                    <div className="fine-due-date-editor">
                      <input
                        type="date"
                        aria-label={`Payment due date for ${record.fine_number}`}
                        value={dueDateDrafts[record.id] ?? (record.due_date ? String(record.due_date).slice(0, 10) : "")}
                        onChange={event => onDueDateChange?.(record.id, event.target.value)}
                        disabled={savingDueDateId === record.id}
                      />
                      <button
                        type="button"
                        className="fine-button fine-button-secondary"
                        onClick={() => onSetDueDate?.(record, dueDateDrafts[record.id])}
                        disabled={savingDueDateId === record.id || !dueDateDrafts[record.id] || dueDateDrafts[record.id] === String(record.due_date || "").slice(0, 10)}
                      >
                        {savingDueDateId === record.id ? "Saving…" : "Save"}
                      </button>
                    </div>
                  ) : record.due_date
                    ? new Date(`${String(record.due_date).slice(0, 10)}T00:00:00`).toLocaleDateString()
                    : "Not set by chairperson"}
                </td>

                <td>
                  <FineStatusBadge status={record.status} />
                </td>

                <td>
                  <div className="fine-action-group">
                    {onView && (
                      <button
                        type="button"
                        className="fine-button fine-button-secondary"
                        onClick={() => onView(record)}
                      >
                        Details
                      </button>
                    )}

                    {canRecordPayment &&
                      Number(record.outstanding_amount) > 0 &&
                      onRecordPayment && (
                        <button
                          type="button"
                          className="fine-button fine-button-primary"
                          onClick={() => onRecordPayment(record)}
                        >
                          Record Payment
                        </button>
                      )}
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export default FineRecordsTable;
