import { useEffect, useState } from 'react'
import Avatar from '../../../shared/components/ui/Avatar.jsx'
import PageHeader from '../../../shared/components/PageHeader.jsx'
import {
  approveMember,
  decideMemberDeletion,
  getMemberDeletionRequests,
  getPendingMembers,
  rejectMember,
} from '../services/adminService.js'
import {
  decideTransactionReversal,
  getTransactionReversalRequests,
} from '../../transactions/services/transactionService.js'
import {
  decideWelfareWithdrawal,
  getWelfareWithdrawals,
} from '../../welfare/services/welfareApi.jsx'
import {
  decideSharesWithdrawal,
  getSharesWithdrawalRequests,
} from '../../shares/services/sharesApi.js'
import { formatCurrency } from '../../../shared/utils/formatCurrency.js'
import useAutoDismiss from '../../../shared/hooks/useAutoDismiss.js'

export default function ApprovalsPage() {
  const [activeTab, setActiveTab] = useState('registrations')
  const [members, setMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [deletionRequests, setDeletionRequests] = useState([])
  const [deletionLoading, setDeletionLoading] = useState(true)
  const [reversalRequests, setReversalRequests] = useState([])
  const [reversalLoading, setReversalLoading] = useState(true)
  const [reversalBusyId, setReversalBusyId] = useState('')
  const [reversalReasons, setReversalReasons] = useState({})
  const [deletionReasons, setDeletionReasons] = useState({})
  const [deletionBusyId, setDeletionBusyId] = useState('')
  const [confirmingDeletion, setConfirmingDeletion] = useState(null)
  const [confirmationError, setConfirmationError] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busyId, setBusyId] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [reversalBusyAction, setReversalBusyAction] = useState('')
  const [welfareWithdrawals, setWelfareWithdrawals] = useState([])
  const [welfareWithdrawalLoading, setWelfareWithdrawalLoading] = useState(true)
  const [welfareWithdrawalBusyId, setWelfareWithdrawalBusyId] = useState('')
  const [sharesWithdrawals, setSharesWithdrawals] = useState([])
  const [sharesWithdrawalLoading, setSharesWithdrawalLoading] = useState(true)
  const [sharesWithdrawalBusyId, setSharesWithdrawalBusyId] = useState('')

  useAutoDismiss(error, setError)
  useAutoDismiss(success, setSuccess)

  useEffect(() => {
    let active = true

    getPendingMembers()
      .then(result => {
        if (active) setMembers(result)
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load registrations.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    getSharesWithdrawalRequests()
      .then(result => {
        if (active) setSharesWithdrawals(result.filter(request => request.status === 'pending'))
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load shares withdrawal requests.')
      })
      .finally(() => {
        if (active) setSharesWithdrawalLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    getWelfareWithdrawals()
      .then(result => {
        if (active) setWelfareWithdrawals(result.filter(request => request.status === 'pending'))
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load welfare withdrawal requests.')
      })
      .finally(() => {
        if (active) setWelfareWithdrawalLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true

    getTransactionReversalRequests()
      .then(result => {
        if (active) setReversalRequests(result)
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load transaction reversal requests.')
      })
      .finally(() => {
        if (active) setReversalLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true

    getMemberDeletionRequests()
      .then(result => {
        if (active) setDeletionRequests(result)
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to load deletion requests.')
      })
      .finally(() => {
        if (active) setDeletionLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  async function decide(member, action) {
    setBusyId(member.id)
    setBusyAction(action)
    setError('')
    setSuccess('')

    try {
      if (action === 'approve') await approveMember(member.id)
      else await rejectMember(member.id)
      setMembers(current => current.filter(item => item.id !== member.id))
      setSuccess(action === 'approve' ? 'Registration approved.' : 'Registration declined.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to update this registration.')
    } finally {
      setBusyId('')
      setBusyAction('')
    }
  }

  async function submitDeletionDecision(request, decision) {
    const reason = String(deletionReasons[request.id] || '').trim()
    setDeletionBusyId(request.id)
    setError('')
    setSuccess('')

    try {
      const result = await decideMemberDeletion(request.id, decision, reason)
      setDeletionRequests(current => current.filter(item => item.id !== request.id))
      setDeletionReasons(current => {
        const next = { ...current }
        delete next[request.id]
        return next
      })
      setSuccess(result.message || 'Deletion request reviewed.')
      setConfirmingDeletion(null)
    } catch (requestError) {
      const message = requestError.message || 'Unable to review this deletion request.'
      if (decision === 'approved') setConfirmationError(message)
      else setError(message)
    } finally {
      setDeletionBusyId('')
    }
  }

  async function decideTransactionReversalRequest(request, decision) {
    const reason = String(reversalReasons[request.id] || '').trim()
    if (reason.length < 5 || reason.length > 1000) {
      setError('Enter a chairperson response reason of 5 to 1000 characters.')
      return
    }

    setReversalBusyId(request.id)
    setReversalBusyAction(decision)
    setError('')
    setSuccess('')

    try {
      const result = await decideTransactionReversal(request.id, decision, reason)
      setReversalRequests(current => current.filter(item => item.id !== request.id))
      setReversalReasons(current => {
        const next = { ...current }
        delete next[request.id]
        return next
      })
      setSuccess(result.message || 'Transaction reversal request reviewed.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to review this reversal request.')
    } finally {
      setReversalBusyId('')
      setReversalBusyAction('')
    }
  }

  function decideDeletion(request, decision) {
    const reason = String(deletionReasons[request.id] || '').trim()
    if (reason.length < 5) {
      setError('Enter a decision reason of at least 5 characters.')
      return
    }

    if (decision === 'approved') {
      setConfirmationError('')
      setConfirmingDeletion(request)
      return
    }

    submitDeletionDecision(request, decision)
  }

  async function decideWelfareRequest(request, approved) {
    setWelfareWithdrawalBusyId(request.id)
    setError('')
    setSuccess('')
    try {
      await decideWelfareWithdrawal(request.id, approved, '')
      setWelfareWithdrawals(current => current.filter(item => item.id !== request.id))
      setSuccess(`Welfare withdrawal ${approved ? 'approved' : 'rejected'}.`)
    } catch (requestError) {
      setError(requestError.message || 'Unable to review this welfare withdrawal.')
    } finally {
      setWelfareWithdrawalBusyId('')
    }
  }

  async function decideSharesRequest(request, approved) {
    setSharesWithdrawalBusyId(request.id)
    setError('')
    setSuccess('')
    try {
      await decideSharesWithdrawal(request.id, approved)
      setSharesWithdrawals(current => current.filter(item => item.id !== request.id))
      setSuccess(`Shares withdrawal ${approved ? 'approved' : 'rejected'}.`)
    } catch (requestError) {
      setError(requestError.message || 'Unable to review this shares withdrawal.')
    } finally {
      setSharesWithdrawalBusyId('')
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="MEMBER MANAGEMENT"
        title="Approvals"
      />
      {error && <p className="app-error" role="alert">{error}</p>}
      {success && <p className="account-success" role="status">{success}</p>}

      <nav className="approval-section-tabs" aria-label="Approval request categories">
        {[
          ['registrations', `Member registrations (${members.length})`],
          ['reversals', `Transaction reversals (${reversalRequests.length})`],
          ['welfare', `Welfare withdrawals (${welfareWithdrawals.length})`],
          ['shares', `Shares withdrawals (${sharesWithdrawals.length})`],
          ['deletions', `Account deletions (${deletionRequests.length})`],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={activeTab === key ? 'active' : ''}
            aria-pressed={activeTab === key}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeTab === 'reversals' && <section className="content-card">
        <div className="account-card-heading">
          <div>
            <h2>Transaction reversal requests</h2>
          </div>
        </div>
        {reversalLoading ? (
          <p>Loading reversal requests…</p>
        ) : reversalRequests.length === 0 ? (
          <p className="empty-state">There are no pending reversal requests.</p>
        ) : (
          <section className="approval-grid">
            {reversalRequests.map(request => (
              <article className="content-card approval-card" key={request.id}>
                <div className="person-cell">
                  <Avatar name={request.requested_by_name} />
                  <b>{request.requested_by_name}</b>
                </div>
                <p>
                  Request to reverse {request.entered_member_name}’s contribution
                  {' '}of {formatCurrency(request.amount)}.
                </p>
                {request.mpesa_reference && (
                  <p>M-Pesa code: <code>{request.mpesa_reference}</code></p>
                )}
                {request.created_at && (
                  <small>
                    Requested {new Intl.DateTimeFormat('en-KE', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }).format(new Date(request.created_at))}
                  </small>
                )}
                <div className="deletion-request-reason">
                  <span>{request.requester_role === 'member' ? 'MEMBER’S REASON' : 'TREASURER’S REASON'}</span>
                  <p>{request.reason}</p>
                </div>
                <div className="deletion-decision-field">
                  <label htmlFor={`reversal-decision-reason-${request.id}`}>
                    Chairperson response reason
                    <textarea
                      className="deletion-decision-textarea"
                      id={`reversal-decision-reason-${request.id}`}
                      placeholder="Explain why you are approving or declining this reversal."
                      value={reversalReasons[request.id] || ''}
                      onChange={event => setReversalReasons(current => ({
                        ...current,
                        [request.id]: event.target.value,
                      }))}
                      minLength={5}
                      maxLength={1000}
                      rows={3}
                      required
                    />
                  </label>
                  <div className="deletion-decision-field-footer">
                    <span>This reason will be sent to the requester and treasurer.</span>
                    <span>{(reversalReasons[request.id] || '').length}/1000</span>
                  </div>
                </div>
                <div className="approval-actions">
                  {request.reversal_allowed === false && (
                    <p className="transaction-action-muted">
                      Reversal window expired after 12 hours.
                    </p>
                  )}
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={request.reversal_allowed === false || reversalBusyId === request.id || String(reversalReasons[request.id] || '').trim().length < 5}
                    onClick={() => decideTransactionReversalRequest(request, 'rejected')}
                  >
                    {reversalBusyId === request.id && reversalBusyAction === 'rejected' ? 'Declining…' : 'Decline'}
                  </button>
                  <button
                    className="primary-button"
                    type="button"
                    disabled={request.reversal_allowed === false || reversalBusyId === request.id || String(reversalReasons[request.id] || '').trim().length < 5}
                    onClick={() => decideTransactionReversalRequest(request, 'approved')}
                  >
                    {reversalBusyId === request.id && reversalBusyAction === 'approved' ? 'Approving…' : 'Approve reversal'}
                  </button>
                </div>
              </article>
            ))}
          </section>
        )}
      </section>}

      {activeTab === 'welfare' && <section className="content-card">
        <div className="account-card-heading">
          <div>
            <h2>Welfare withdrawal requests</h2>
          </div>
        </div>
        {welfareWithdrawalLoading ? (
          <p>Loading welfare withdrawal requests…</p>
        ) : welfareWithdrawals.length === 0 ? (
          <p className="empty-state">There are no pending welfare withdrawal requests.</p>
        ) : (
          <section className="approval-grid">
            {welfareWithdrawals.filter(request => request.status === 'pending').map(request => (
              <article className="content-card approval-card" key={request.id}>
                <h3>{request.affected_member_name || 'Member not specified'}</h3>
                <p><strong>Amount:</strong> {formatCurrency(request.requested_amount)}</p>
                <p><strong>Purpose:</strong> {request.purpose}</p>
                <p><strong>Requested by:</strong> {request.requester_name || 'Treasurer'}</p>
                <div className="approval-actions">
                  <button className="secondary-button" type="button" disabled={welfareWithdrawalBusyId === request.id} onClick={() => decideWelfareRequest(request, false)}>
                    {welfareWithdrawalBusyId === request.id ? 'Reviewing…' : 'Reject'}
                  </button>
                  <button className="primary-button" type="button" disabled={welfareWithdrawalBusyId === request.id} onClick={() => decideWelfareRequest(request, true)}>
                    {welfareWithdrawalBusyId === request.id ? 'Reviewing…' : 'Approve'}
                  </button>
                </div>
              </article>
            ))}
          </section>
        )}
      </section>}

      {activeTab === 'shares' && <section className="content-card">
        <div className="account-card-heading">
          <div>
            <h2>Shares withdrawal requests</h2>
          </div>
        </div>
        {sharesWithdrawalLoading ? (
          <p>Loading shares withdrawal requests…</p>
        ) : sharesWithdrawals.length === 0 ? (
          <p className="empty-state">There are no pending shares withdrawal requests.</p>
        ) : (
          <section className="approval-grid">
            {sharesWithdrawals.map(request => (
              <article className="content-card approval-card" key={request.id}>
                <h3>{request.member_name}</h3>
                <p><strong>Amount:</strong> {formatCurrency(request.requested_amount)}</p>
                <p>
                  <strong>Reason:</strong>{' '}
                  {request.reason_type === 'other' ? `Other: ${request.reason}` : request.reason}
                </p>
                {request.requested_at && (
                  <small>
                    Requested {new Intl.DateTimeFormat('en-KE', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: 'Africa/Nairobi',
                    }).format(new Date(request.requested_at))}
                  </small>
                )}
                <div className="approval-actions">
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={sharesWithdrawalBusyId === request.id}
                    onClick={() => decideSharesRequest(request, false)}
                  >
                    {sharesWithdrawalBusyId === request.id ? 'Reviewing…' : 'Reject'}
                  </button>
                  <button
                    className="primary-button"
                    type="button"
                    disabled={sharesWithdrawalBusyId === request.id}
                    onClick={() => decideSharesRequest(request, true)}
                  >
                    {sharesWithdrawalBusyId === request.id ? 'Reviewing…' : 'Approve'}
                  </button>
                </div>
              </article>
            ))}
          </section>
        )}
      </section>}

      {activeTab === 'deletions' && <section className="content-card">
        <div className="account-card-heading">
          <div>
            <h2>Member account deletion requests</h2>
          </div>
        </div>
        {deletionLoading ? (
          <p>Loading deletion requests…</p>
        ) : deletionRequests.length === 0 ? (
          <p className="empty-state">There are no pending account deletion requests.</p>
        ) : (
          <section className="approval-grid">
            {deletionRequests.map(request => (
              <article className="content-card approval-card" key={request.id}>
                <div className="person-cell">
                  <Avatar name={request.memberName} />
                  <b>{request.memberName}</b>
                </div>
                {request.requestedAt && (
                  <small>
                    Requested {new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium' }).format(new Date(request.requestedAt))}
                  </small>
                )}
                <div className="deletion-request-reason">
                  <span>MEMBER’S REQUEST REASON</span>
                  <p>{request.requestReason}</p>
                </div>
                <div className="deletion-decision-field">
                  <label htmlFor={`deletion-decision-reason-${request.id}`}>
                  Decision reason
                  <textarea
                    className="deletion-decision-textarea"
                    id={`deletion-decision-reason-${request.id}`}
                    placeholder="Explain why you are approving or declining this request."
                    value={deletionReasons[request.id] || ''}
                    onChange={event => setDeletionReasons(current => ({
                      ...current,
                      [request.id]: event.target.value,
                    }))}
                    minLength={5}
                    maxLength={1000}
                    rows={3}
                    required
                  />
                  </label>
                  <div className="deletion-decision-field-footer">
                    <span>This reason will be recorded in the audit log and shared in notifications.</span>
                    <span>{(deletionReasons[request.id] || '').length}/1000</span>
                  </div>
                </div>
                <p className="password-change-hint">
                  Approving anonymizes the member account but preserves transaction records.
                </p>
                <div className="approval-actions">
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={deletionBusyId === request.id || (deletionReasons[request.id] || '').trim().length < 5}
                    onClick={() => decideDeletion(request, 'rejected')}
                  >
                    {deletionBusyId === request.id ? 'Declining…' : 'Decline request'}
                  </button>
                  <button
                    className="primary-button"
                    type="button"
                    disabled={deletionBusyId === request.id || (deletionReasons[request.id] || '').trim().length < 5}
                    onClick={() => decideDeletion(request, 'approved')}
                  >
                    {deletionBusyId === request.id ? 'Approving…' : 'Approve deletion'}
                  </button>
                </div>
              </article>
            ))}
          </section>
        )}

        {confirmingDeletion && (
          <div className="deletion-confirmation-backdrop">
            <section
              className="deletion-confirmation-dialog"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="deletion-confirmation-title"
              aria-describedby="deletion-confirmation-description"
            >
              <h2 id="deletion-confirmation-title">Approve account deletion?</h2>
              <p id="deletion-confirmation-description">
                This will anonymize <strong>{confirmingDeletion.memberName}</strong>’s
                account and revoke their access. Their transaction records will remain
                unchanged. Fellow active members will receive a notification with your
                recorded reason.
              </p>
              <div className="deletion-confirmation-reason">
                <span>RECORDED DECISION REASON</span>
                <p>{deletionReasons[confirmingDeletion.id]}</p>
              </div>
              {confirmationError && (
                <p className="app-error" role="alert">{confirmationError}</p>
              )}
              <div className="deletion-confirmation-actions">
                <button
                  type="button"
                  className="secondary-button"
                  autoFocus
                  onClick={() => {
                    setConfirmingDeletion(null)
                    setConfirmationError('')
                  }}
                  disabled={deletionBusyId === confirmingDeletion.id}
                >
                  Go back
                </button>
                <button
                  type="button"
                  className="deletion-confirm-button"
                  onClick={() => submitDeletionDecision(confirmingDeletion, 'approved')}
                  disabled={deletionBusyId === confirmingDeletion.id}
                >
                  {deletionBusyId === confirmingDeletion.id ? 'Approving…' : 'Confirm deletion'}
                </button>
              </div>
            </section>
          </div>
        )}
      </section>}

      {activeTab === 'registrations' && (loading ? (
        <section className="content-card"><p>Loading registrations…</p></section>
      ) : members.length === 0 ? (
        <section className="content-card">
          <p className="empty-state">There are no pending registrations.</p>
        </section>
      ) : (
        <>
          <div className="notice-card">
            <b>{members.length} registrations need your attention</b>
            <p>Approved members can sign in and view their contribution records.</p>
          </div>
          <section className="approval-grid">
            {members.map(member => (
              <article className="content-card approval-card" key={member.id}>
                <div className="person-cell">
                  <Avatar name={member.fullName} />
                  <b>{member.fullName}</b>
                </div>
                <p>{member.phone}</p>
                {member.registeredAt && (
                  <small>
                    Applied {new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium' }).format(new Date(member.registeredAt))}
                  </small>
                )}
                <div className="approval-actions">
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={busyId === member.id}
                    onClick={() => decide(member, 'reject')}
                  >
                    {busyId === member.id && busyAction === 'reject' ? 'Declining…' : 'Decline'}
                  </button>
                  <button
                    className="primary-button"
                    type="button"
                    disabled={busyId === member.id}
                    onClick={() => decide(member, 'approve')}
                  >
                    {busyId === member.id && busyAction === 'approve' ? 'Approving…' : 'Approve'}
                  </button>
                </div>
              </article>
            ))}
          </section>
        </>
      ))}
    </>
  )
}
