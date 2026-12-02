import { useEffect, useState } from 'react'
import PageHeader from '../../../shared/components/PageHeader.jsx'
import { PaymentReconciliationQueue, StkPushPanel } from '../../../shared/components/PaymentPanels.jsx'
import { notifyPaymentReconciliationUpdated } from '../../../shared/services/paymentApi.js'
import { formatCurrency } from '../../../shared/utils/formatCurrency.js'
import { getMembers } from '../../members/services/memberService.js'
import {
  completeSharesWithdrawal,
  addSharesWithdrawalReason,
  decideSharesWithdrawal,
  getAllSharesTransactions,
  getSharesWithdrawalReasons,
  getSharesStatement,
  getSharesWithdrawalRequests,
  recordSharesDeposit,
  requestSharesWithdrawal,
  deleteSharesWithdrawalReason,
  setSharesWithdrawalReasonActive,
} from '../services/sharesApi.js'
import '../shares.css'

function formatDate(value) {
  if (!value) return '—'
  const date = String(value).slice(0, 10)
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeZone: 'Africa/Nairobi',
  }).format(new Date(`${date}T00:00:00Z`))
}

function formatDateTime(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-KE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Nairobi',
  }).format(new Date(value))
}

function formatPaymentMethod(value) {
  if (value === 'cash') return 'Cash'
  if (value === 'mpesa') return 'M-Pesa'
  return '—'
}

function amountToCents(value) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return 0
  return Math.round(amount * 100)
}

function memberOptionLabel(member) {
  const roleLabels = {
    chairperson: 'Chairperson',
    treasurer: 'Treasurer',
    secretary: 'Secretary',
  }
  const roleLabel = roleLabels[String(member.role || '').toLowerCase()]
  return roleLabel ? `${member.fullName} (${roleLabel})` : member.fullName
}

export default function SharesPage({ user }) {
  const role = String(user?.role || '').toLowerCase().replace(/\s+/g, '')
  const canViewIndividualStatements = ['treasurer', 'secretary'].includes(role)
  const canViewStatement = role === 'member' || canViewIndividualStatements
  const canViewAllTransactions = role === 'chairperson'
  const [members, setMembers] = useState([])
  const [selectedMemberId, setSelectedMemberId] = useState(
    role === 'member' ? user?.id || '' : '',
  )
  const [statement, setStatement] = useState(null)
  const [requests, setRequests] = useState([])
  const [allTransactions, setAllTransactions] = useState([])
  const [transactionPagination, setTransactionPagination] = useState(null)
  const [withdrawalReasons, setWithdrawalReasons] = useState([])
  const [loadingMembers, setLoadingMembers] = useState(canViewIndividualStatements)
  const [loadingStatement, setLoadingStatement] = useState(true)
  const [loadingRequests, setLoadingRequests] = useState(true)
  const [loadingTransactions, setLoadingTransactions] = useState(canViewAllTransactions)
  const [loadingMoreTransactions, setLoadingMoreTransactions] = useState(false)
  const [loadingReasons, setLoadingReasons] = useState(true)
  const [busy, setBusy] = useState(false)
  const [savingReason, setSavingReason] = useState(false)
  const [busyReasonId, setBusyReasonId] = useState('')
  const [confirmingReasonDeletion, setConfirmingReasonDeletion] = useState(null)
  const [busyRequestId, setBusyRequestId] = useState('')
  const [processingRequestId, setProcessingRequestId] = useState('')
  const [payoutDetails, setPayoutDetails] = useState({
    actualWithdrawalDate: '',
    reference: '',
    paymentMethod: '',
  })
  const [depositForm, setDepositForm] = useState({
    amount: '',
    notes: '',
    paymentMethod: '',
    mpesaReference: '',
  })
  const [withdrawalForm, setWithdrawalForm] = useState({
    amount: '',
    reasonOptionId: '',
    otherReason: '',
  })
  const [showWithdrawalForm, setShowWithdrawalForm] = useState(false)
  const [reasonLabel, setReasonLabel] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    let active = true
    getSharesWithdrawalRequests()
      .then(result => {
        if (active) setRequests(result)
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load shares withdrawal requests.')
      })
      .finally(() => {
        if (active) setLoadingRequests(false)
      })
    return () => {
      active = false
    }
  }, [user?.id])

  useEffect(() => {
    if (!canViewAllTransactions) return undefined
    let active = true
    getAllSharesTransactions()
      .then(result => {
        if (!active) return
        setAllTransactions(result.transactions || [])
        setTransactionPagination(result.pagination || null)
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load the all-member shares transaction list.')
      })
      .finally(() => {
        if (active) setLoadingTransactions(false)
      })
    return () => {
      active = false
    }
  }, [canViewAllTransactions])

  useEffect(() => {
    let active = true
    getSharesWithdrawalReasons()
      .then(result => {
        if (active) setWithdrawalReasons(result)
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load withdrawal reasons.')
      })
      .finally(() => {
        if (active) setLoadingReasons(false)
      })
    return () => {
      active = false
    }
  }, [user?.id])

  useEffect(() => {
    if (!canViewIndividualStatements) return undefined
    let active = true
    getMembers()
      .then(result => {
        if (!active) return
        setMembers(result)
        setSelectedMemberId(current => current || result[0]?.id || '')
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load members.')
      })
      .finally(() => {
        if (active) setLoadingMembers(false)
      })
    return () => {
      active = false
    }
  }, [canViewIndividualStatements])

  useEffect(() => {
    if (!canViewIndividualStatements && role !== 'member') return undefined
    if (!selectedMemberId) return undefined
    let active = true
    getSharesStatement(selectedMemberId)
      .then(result => {
        if (active) setStatement(result)
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load the shares statement.')
      })
      .finally(() => {
        if (active) setLoadingStatement(false)
      })
    return () => {
      active = false
    }
  }, [canViewIndividualStatements, role, selectedMemberId])

  async function loadMoreTransactions() {
    if (!transactionPagination?.hasMore || loadingMoreTransactions) return
    setLoadingMoreTransactions(true)
    setError('')
    try {
      const result = await getAllSharesTransactions({
        limit: transactionPagination.limit,
        offset: transactionPagination.offset + transactionPagination.count,
      })
      setAllTransactions(current => [...current, ...(result.transactions || [])])
      setTransactionPagination(result.pagination || null)
    } catch (requestError) {
      setError(requestError.message || 'Unable to load more shares transactions.')
    } finally {
      setLoadingMoreTransactions(false)
    }
  }

  async function refreshRequests() {
    setRequests(await getSharesWithdrawalRequests())
  }

  async function refreshStatement() {
    if (!selectedMemberId) return
    setStatement(await getSharesStatement(selectedMemberId))
  }

  async function handleDeposit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const result = await recordSharesDeposit({
        memberUserId: selectedMemberId,
        ...depositForm,
      })
      if (result.reconciliationRequired) {
        notifyPaymentReconciliationUpdated()
        setSuccess('Payment was not added to the shares balance. It has been sent to reconciliation for review.')
        return
      }
      setDepositForm({ amount: '', notes: '', paymentMethod: '', mpesaReference: '' })
      await refreshStatement()
      setSuccess(`Shares deposit recorded. Transaction reference: ${result.reference}.`)
    } catch (requestError) {
      setError(requestError.message || 'Unable to record the shares deposit.')
    } finally {
      setBusy(false)
    }
  }

  async function handleWithdrawalRequest(event) {
    event.preventDefault()
    const requestedCents = amountToCents(withdrawalForm.amount)
    const balanceCents = amountToCents(statement?.current_balance)
    const availableCents = amountToCents(statement?.available_balance)
    if (requestedCents > balanceCents) {
      setError('Withdrawal request amount cannot exceed your individual shares balance.')
      setSuccess('')
      return
    }
    if (requestedCents > availableCents) {
      setError('Withdrawal request amount cannot exceed your available shares balance.')
      setSuccess('')
      return
    }
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const { amount, reasonOptionId, otherReason } = withdrawalForm
      await requestSharesWithdrawal({
        amount,
        ...(reasonOptionId === 'other' ? { otherReason } : { reasonOptionId }),
      })
      setWithdrawalForm({ amount: '', reasonOptionId: '', otherReason: '' })
      setShowWithdrawalForm(false)
      await refreshRequests()
      setSuccess('Your shares withdrawal request was submitted to the chairperson.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to submit your shares withdrawal request.')
    } finally {
      setBusy(false)
    }
  }

  async function handleAddReason(event) {
    event.preventDefault()
    setSavingReason(true)
    setError('')
    setSuccess('')
    try {
      await addSharesWithdrawalReason(reasonLabel)
      setReasonLabel('')
      setWithdrawalReasons(await getSharesWithdrawalReasons())
      setSuccess('Withdrawal reason added to the member options.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to add the withdrawal reason.')
    } finally {
      setSavingReason(false)
    }
  }

  async function handleReasonStatusChange(reason) {
    setBusyReasonId(reason.id)
    setError('')
    setSuccess('')
    try {
      await setSharesWithdrawalReasonActive(reason.id, !reason.is_active)
      setWithdrawalReasons(await getSharesWithdrawalReasons())
      setSuccess(`Withdrawal reason ${reason.is_active ? 'deactivated' : 'activated'}.`)
    } catch (requestError) {
      setError(requestError.message || 'Unable to update the withdrawal reason.')
    } finally {
      setBusyReasonId('')
    }
  }

  async function handleDeleteReason() {
    if (!confirmingReasonDeletion) return
    const reason = confirmingReasonDeletion
    setBusyReasonId(reason.id)
    setError('')
    setSuccess('')
    try {
      await deleteSharesWithdrawalReason(reason.id)
      setWithdrawalReasons(current => current.filter(item => item.id !== reason.id))
      setConfirmingReasonDeletion(null)
      setSuccess('Withdrawal reason deleted.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to delete the withdrawal reason.')
    } finally {
      setBusyReasonId('')
    }
  }

  async function handleDecision(request, approved) {
    setBusyRequestId(request.id)
    setError('')
    setSuccess('')
    try {
      await decideSharesWithdrawal(request.id, approved)
      await refreshRequests()
      if (request.member_user_id === selectedMemberId) await refreshStatement()
      setSuccess(`Shares withdrawal request ${approved ? 'approved' : 'rejected'}.`)
    } catch (requestError) {
      setError(requestError.message || 'Unable to decide the shares withdrawal request.')
    } finally {
      setBusyRequestId('')
    }
  }

  async function handleCompleteWithdrawal(event, request) {
    event.preventDefault()
    setBusyRequestId(request.id)
    setError('')
    setSuccess('')
    try {
      const completedRequest = await completeSharesWithdrawal(request.id, payoutDetails)
      setProcessingRequestId('')
      setPayoutDetails({ actualWithdrawalDate: '', reference: '', paymentMethod: '' })
      const updatedRequests = await getSharesWithdrawalRequests()
      setRequests(updatedRequests)
      if (completedRequest.member_user_id === selectedMemberId) {
        setStatement(await getSharesStatement(completedRequest.member_user_id))
      } else {
        setSelectedMemberId(completedRequest.member_user_id)
      }
      setSuccess('Withdrawal payment recorded and the shares balance updated.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to record the withdrawal payment.')
    } finally {
      setBusyRequestId('')
    }
  }

  const canRecordDeposit = role === 'treasurer'
  const canApproveRequests = role === 'chairperson'
  const canCompleteWithdrawals = role === 'treasurer'
  const canManageReasons = role === 'chairperson'
  const activeWithdrawalReasons = withdrawalReasons.filter(reason => reason.is_active)

  return (
    <main className="shares-module">
      <PageHeader
        eyebrow="SEPARATE FINANCIAL REGISTER"
        title="Shares Management"
      />

      {error && <p className="shares-alert shares-alert-error" role="alert">{error}</p>}
      {success && <p className="shares-alert shares-alert-success" role="status">{success}</p>}

      {canManageReasons && (
        <section className="shares-panel">
          <h2>Manage withdrawal reasons</h2>
          <form className="shares-form" onSubmit={handleAddReason}>
            <label className="shares-form-wide">
              New reason
              <input
                type="text"
                minLength="3"
                maxLength="160"
                required
                value={reasonLabel}
                onChange={event => setReasonLabel(event.target.value)}
                placeholder="Add a reason members may select"
              />
            </label>
            <button className="shares-button shares-button-primary" type="submit" disabled={savingReason}>
              {savingReason ? 'Adding…' : 'Add reason'}
            </button>
          </form>
          {loadingReasons ? (
            <p className="shares-empty">Loading reasons…</p>
          ) : withdrawalReasons.length === 0 ? (
            <p className="shares-empty">No listed reasons yet. Members can still use “Other”.</p>
          ) : (
            <ul className="shares-reason-list">
              {withdrawalReasons.map(reason => (
                <li key={reason.id}>
                  <span>{reason.label}{reason.is_active ? '' : ' (inactive)'}</span>
                  <div className="shares-actions">
                    <button
                      className="shares-button shares-button-secondary"
                      type="button"
                      disabled={busyReasonId === reason.id}
                      onClick={() => handleReasonStatusChange(reason)}
                    >
                      {busyReasonId === reason.id
                        ? 'Saving…'
                        : reason.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                    <button
                      className="shares-button shares-button-danger"
                      type="button"
                      disabled={busyReasonId === reason.id}
                      onClick={() => {
                        setError('')
                        setConfirmingReasonDeletion(reason)
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {confirmingReasonDeletion && (
            <div className="in-app-dialog-backdrop">
              <section
                className="in-app-dialog"
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="delete-withdrawal-reason-title"
                aria-describedby="delete-withdrawal-reason-description"
              >
                <h2 id="delete-withdrawal-reason-title">Delete withdrawal reason?</h2>
                <p id="delete-withdrawal-reason-description">
                  Delete “{confirmingReasonDeletion.label}”? Reasons used by existing withdrawal requests cannot be deleted.
                </p>
                {error && <p className="shares-alert shares-alert-error" role="alert">{error}</p>}
                <div className="in-app-dialog-actions">
                  <button
                    type="button"
                    className="shares-button shares-button-secondary"
                    onClick={() => setConfirmingReasonDeletion(null)}
                    disabled={busyReasonId === confirmingReasonDeletion.id}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="shares-button shares-button-danger"
                    onClick={handleDeleteReason}
                    disabled={busyReasonId === confirmingReasonDeletion.id}
                  >
                    {busyReasonId === confirmingReasonDeletion.id ? 'Deleting…' : 'Confirm delete'}
                  </button>
                </div>
              </section>
            </div>
          )}
        </section>
      )}

      {canViewIndividualStatements && (
        <section className="shares-panel shares-member-picker">
          <div>
            <label htmlFor="shares-member">Member statement</label>
          </div>
          <select
            id="shares-member"
            value={selectedMemberId}
            onChange={event => {
              setStatement(null)
              setLoadingStatement(true)
              setSelectedMemberId(event.target.value)
            }}
            disabled={loadingMembers}
          >
            <option value="">{loadingMembers ? 'Loading members…' : 'Select a member'}</option>
            {members.map(member => (
              <option key={member.id} value={member.id}>{memberOptionLabel(member)}</option>
            ))}
          </select>
        </section>
      )}

      <StkPushPanel
        user={user}
        fundType="shares"
        fundKey="shares"
        members={members}
        memberId={selectedMemberId}
        purposeLabel="Deposit purpose"
      />
      <PaymentReconciliationQueue user={user} />

      {canViewAllTransactions && (
        <section className="shares-panel shares-transactions-panel">
          <h2>All members’ shares transactions</h2>
          {loadingTransactions ? (
            <p className="shares-empty">Loading all-member transactions…</p>
          ) : allTransactions.length === 0 ? (
            <p className="shares-empty">No shares transactions have been recorded.</p>
          ) : (
            <>
              <div className="shares-table-wrap">
                <table className="shares-table">
                  <thead>
                    <tr><th>Date</th><th>Member</th><th>Transaction</th><th>Payment method</th><th>Amount</th><th>Balance after</th><th>M-Pesa / internal reference</th><th>Recorded by</th></tr>
                  </thead>
                  <tbody>
                    {allTransactions.map(entry => (
                      <tr key={entry.id}>
                        <td>{formatDateTime(entry.created_at)}</td>
                        <td>{entry.member_name}</td>
                        <td>{entry.entry_type === 'deposit' ? 'Deposit' : 'Withdrawal'}</td>
                        <td>{formatPaymentMethod(entry.payment_method)}</td>
                        <td>{formatCurrency(entry.amount)}</td>
                        <td>{formatCurrency(entry.balance_after)}</td>
                        <td>{entry.mpesa_reference || entry.reference}</td>
                        <td>{entry.recorded_by_name || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {transactionPagination?.hasMore && (
                <button
                  className="shares-button shares-button-secondary shares-load-more"
                  type="button"
                  disabled={loadingMoreTransactions}
                  onClick={loadMoreTransactions}
                >
                  {loadingMoreTransactions ? 'Loading…' : 'Load more transactions'}
                </button>
              )}
            </>
          )}
          {transactionPagination && (
            <p className="shares-table-count">
              Showing {allTransactions.length} of {transactionPagination.total} transactions
            </p>
          )}
        </section>
      )}

      {canViewStatement && statement && (
        <>
          <section className="shares-summary" aria-label="Shares balance summary">
            <article><span>Member</span><strong>{statement.member_name}</strong></article>
            <article><span>Total shares recorded</span><strong>{formatCurrency(statement.total_shares_money)}</strong></article>
            <article><span>Completed withdrawals</span><strong>{formatCurrency(statement.total_withdrawn)}</strong></article>
            <article><span>Current shares balance</span><strong>{formatCurrency(statement.current_balance)}</strong></article>
            <article><span>Available after approved requests</span><strong>{formatCurrency(statement.available_balance)}</strong></article>
          </section>

          {canRecordDeposit && (
            <section className="shares-panel">
              <h2>Record a shares deposit</h2>
              <form className="shares-form" onSubmit={handleDeposit}>
                <label>
                  Amount received
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={depositForm.amount}
                    onChange={event => setDepositForm(current => ({ ...current, amount: event.target.value }))}
                  />
                </label>
                <label>
                  Payment method
                  <select
                    required
                    value={depositForm.paymentMethod}
                    onChange={event => setDepositForm(current => ({
                      ...current,
                      paymentMethod: event.target.value,
                      mpesaReference: '',
                    }))}
                  >
                    <option value="">Select a method</option>
                    <option value="cash">Cash</option>
                    <option value="mpesa">M-Pesa</option>
                  </select>
                </label>
                {depositForm.paymentMethod === 'mpesa' && (
                  <label>
                    M-Pesa reference
                    <input
                      type="text"
                      maxLength="100"
                      required
                      value={depositForm.mpesaReference}
                      onChange={event => setDepositForm(current => ({
                        ...current,
                        mpesaReference: event.target.value,
                      }))}
                    />
                  </label>
                )}
                <label className="shares-form-wide">
                  Notes (optional)
                  <input
                    type="text"
                    maxLength="1000"
                    value={depositForm.notes}
                    onChange={event => setDepositForm(current => ({ ...current, notes: event.target.value }))}
                  />
                </label>
                <button className="shares-button shares-button-primary" type="submit" disabled={busy || !selectedMemberId}>
                  {busy ? 'Saving…' : 'Record deposit'}
                </button>
              </form>
            </section>
          )}

          {role === 'member' && (
            <section className="shares-panel">
              <h2>Shares withdrawal</h2>
              {!showWithdrawalForm ? (
                <>
                  <p>Submit a request when you need to withdraw from your available shares balance.</p>
                  <button
                    className="shares-button shares-button-primary"
                    type="button"
                    onClick={() => setShowWithdrawalForm(true)}
                  >
                    Request withdrawal
                  </button>
                </>
              ) : (
                <>
                  <p>Choose a reason from the chairperson’s list or select “Other” and explain. Approval does not mean payment has been made.</p>
              <form className="shares-form" onSubmit={handleWithdrawalRequest}>
                <label>
                  Amount requested
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={statement.available_balance}
                    required
                    value={withdrawalForm.amount}
                    onChange={event => setWithdrawalForm(current => ({ ...current, amount: event.target.value }))}
                  />
                </label>
                <label className="shares-form-wide">
                  Reason for withdrawal
                  <select
                    required
                    value={withdrawalForm.reasonOptionId}
                    disabled={loadingReasons}
                    onChange={event => setWithdrawalForm(current => ({
                      ...current,
                      reasonOptionId: event.target.value,
                      otherReason: '',
                    }))}
                  >
                    <option value="">{loadingReasons ? 'Loading reasons…' : 'Select a reason'}</option>
                    {activeWithdrawalReasons.map(reason => (
                      <option key={reason.id} value={reason.id}>{reason.label}</option>
                    ))}
                    <option value="other">Other</option>
                  </select>
                </label>
                {withdrawalForm.reasonOptionId === 'other' && (
                  <label className="shares-form-wide">
                    Explain your reason
                    <textarea
                      minLength="3"
                      maxLength="1000"
                      required
                      rows="3"
                      value={withdrawalForm.otherReason}
                      onChange={event => setWithdrawalForm(current => ({ ...current, otherReason: event.target.value }))}
                    />
                  </label>
                )}
                <button className="shares-button shares-button-primary" type="submit" disabled={busy}>
                  {busy ? 'Submitting…' : 'Submit request'}
                </button>
                <button
                  className="shares-button shares-button-secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => setShowWithdrawalForm(false)}
                >
                  Cancel
                </button>
              </form>
                </>
              )}
            </section>
          )}

          <section className="shares-panel shares-transactions-panel">
            <h2>Individual shares statement</h2>
            {loadingStatement ? (
              <p className="shares-empty">Loading statement…</p>
            ) : statement.transactions.length === 0 ? (
              <p className="shares-empty">No shares transactions have been recorded for this member.</p>
            ) : (
              <div className="shares-table-wrap">
                <table className="shares-table">
                  <thead>
                    <tr><th>Date</th><th>Transaction</th><th>Payment method</th><th>Amount</th><th>Balance after</th><th>M-Pesa / internal reference</th><th>Recorded by</th></tr>
                  </thead>
                  <tbody>
                    {statement.transactions.map(entry => (
                      <tr key={entry.id}>
                        <td>{formatDateTime(entry.created_at)}</td>
                        <td>{entry.entry_type === 'deposit' ? 'Deposit' : 'Withdrawal'}</td>
                        <td>{formatPaymentMethod(entry.payment_method)}</td>
                        <td>{formatCurrency(entry.amount)}</td>
                        <td>{formatCurrency(entry.balance_after)}</td>
                        <td>{entry.mpesa_reference || entry.reference}</td>
                        <td>{entry.recorded_by_name || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <section className="shares-panel shares-transactions-panel">
        <h2>Withdrawal requests</h2>
        {loadingRequests ? (
          <p className="shares-empty">Loading requests…</p>
        ) : requests.length === 0 ? (
          <p className="shares-empty">No shares withdrawal requests have been submitted.</p>
        ) : (
          <div className="shares-table-wrap">
            <table className="shares-table">
              <thead>
                <tr><th>Member</th><th>Amount</th><th>Reason</th><th>Requested</th><th>Status</th><th>Decision / payment</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {requests.map(request => (
                  <tr key={request.id}>
                    <td>{request.member_name}</td>
                    <td>{formatCurrency(request.requested_amount)}</td>
                    <td className="shares-reason">
                      {request.reason_type === 'other' ? `Other: ${request.reason}` : request.reason}
                    </td>
                    <td>{formatDateTime(request.requested_at)}</td>
                    <td><span className={`shares-status shares-status-${request.status}`}>{request.status}</span></td>
                    <td>
                      {request.status === 'completed'
                        ? `${formatDate(request.actual_withdrawal_date)} · ${formatPaymentMethod(request.withdrawal_payment_method)} · ${request.withdrawal_reference} · ${request.processor_name || 'Processor unavailable'}`
                        : request.reviewer_name
                          ? `${request.reviewer_name} · ${formatDateTime(request.reviewed_at)}`
                          : '—'}
                    </td>
                    <td>
                      {canApproveRequests && request.status === 'pending' && (
                        <div className="shares-actions">
                          <button
                            className="shares-button shares-button-primary"
                            type="button"
                            disabled={busyRequestId === request.id}
                            onClick={() => handleDecision(request, true)}
                          >
                            Approve
                          </button>
                          <button
                            className="shares-button shares-button-danger"
                            type="button"
                            disabled={busyRequestId === request.id}
                            onClick={() => handleDecision(request, false)}
                          >
                            Reject
                          </button>
                        </div>
                      )}
                      {canCompleteWithdrawals && request.status === 'approved' && (
                        processingRequestId === request.id ? (
                          <form className="shares-payout-form" onSubmit={event => handleCompleteWithdrawal(event, request)}>
                            <label>
                              Actual payment date
                              <input
                                type="date"
                                required
                                value={payoutDetails.actualWithdrawalDate}
                                onChange={event => setPayoutDetails(current => ({ ...current, actualWithdrawalDate: event.target.value }))}
                              />
                            </label>
                            <label>
                              Payment reference
                              <input
                                type="text"
                                required
                                maxLength="100"
                                value={payoutDetails.reference}
                                onChange={event => setPayoutDetails(current => ({ ...current, reference: event.target.value }))}
                              />
                            </label>
                            <label>
                              Payment method
                              <select
                                required
                                value={payoutDetails.paymentMethod}
                                onChange={event => setPayoutDetails(current => ({
                                  ...current,
                                  paymentMethod: event.target.value,
                                }))}
                              >
                                <option value="">Select a method</option>
                                <option value="cash">Cash</option>
                                <option value="mpesa">M-Pesa</option>
                              </select>
                            </label>
                            <button className="shares-button shares-button-primary" type="submit" disabled={busyRequestId === request.id}>
                              {busyRequestId === request.id ? 'Saving…' : 'Record payment'}
                            </button>
                            <button className="shares-button shares-button-secondary" type="button" onClick={() => setProcessingRequestId('')}>
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <button className="shares-button shares-button-primary" type="button" onClick={() => setProcessingRequestId(request.id)}>
                            Record payout
                          </button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  )
}
