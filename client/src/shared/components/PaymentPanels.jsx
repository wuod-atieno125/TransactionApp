import { useEffect, useMemo, useState } from 'react'
import { getMembers } from '../../modules/members/services/memberService.js'
import {
  getPaymentExceptions,
  getStkAvailability,
  getStkRequests,
  initiateStkPayment,
  investigateStkPayment,
  resolvePaymentException,
} from '../services/paymentApi.js'
import '../styles/payments.css'

const OFFICIAL_ROLES = ['treasurer', 'chairperson']

function formatAmount(value) {
  return Number(value || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function isUnresolvedRequest(request) {
  return ['initiating', 'pending'].includes(request.request_status) ||
    (request.request_status === 'succeeded' && request.posting_status === 'pending')
}

export function StkPushPanel({
  user,
  fundType,
  fundKey,
  fundOptions = [],
  members = [],
  memberId,
  purposeLabel,
  minimumAmount = 1,
}) {
  const role = String(user?.role || '').toLowerCase().replace(/\s+/g, '')
  const canInitiate = role === 'member' || role === 'treasurer'
  const [selectedMemberId, setSelectedMemberId] = useState('')
  const [selectedFundKey, setSelectedFundKey] = useState('')
  const effectiveMemberId = role === 'member'
    ? user?.id || ''
    : memberId || selectedMemberId
  const selectedFundIsActive = fundOptions.some(option =>
    option.id === selectedFundKey && option.status === 'active'
  )
  const effectiveFundKey = fundType === 'emergency'
    ? (selectedFundIsActive ? selectedFundKey : fundOptions.find(option => option.status === 'active')?.id || '')
    : fundKey
  const [available, setAvailable] = useState(false)
  const [requestState, setRequestState] = useState({ key: '', requests: [], loading: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [amount, setAmount] = useState('')
  const [purpose, setPurpose] = useState(purposeLabel || '')
  const [obligationKey, setObligationKey] = useState('')
  const [evidenceRequestId, setEvidenceRequestId] = useState('')
  const [evidence, setEvidence] = useState({
    amount: '',
    mpesaReference: '',
    phoneNumber: '',
    transactionAt: '',
  })

  const currentObligationKey = fundType === 'emergency'
    ? `emergency-${effectiveFundKey}`
    : obligationKey.trim()
  const requestKey = `${fundType}:${effectiveFundKey}:${effectiveMemberId}:${currentObligationKey}`
  const requests = useMemo(
    () => requestState.key === requestKey ? requestState.requests : [],
    [requestKey, requestState.key, requestState.requests],
  )
  const loading = Boolean(effectiveFundKey && effectiveMemberId) &&
    (requestState.key !== requestKey || requestState.loading)
  const currentObligation = useMemo(() => requests.find(request =>
    request.member_user_id === effectiveMemberId &&
    request.obligation_key === currentObligationKey
  ), [currentObligationKey, effectiveMemberId, requests])
  const selectedEmergency = fundOptions.find(option => option.id === effectiveFundKey)
  const amountLimit = currentObligation
    ? Number(currentObligation.due_amount)
    : fundType === 'emergency'
      ? Number(selectedEmergency?.required_amount)
      : undefined
  const amountMinimum = currentObligation ? 1 : minimumAmount
  const pendingRequest = requests.find(request =>
    request.member_user_id === effectiveMemberId &&
    request.obligation_key === currentObligationKey && isUnresolvedRequest(request)
  )
  const latestRequest = requests.find(request =>
    request.member_user_id === effectiveMemberId &&
    request.obligation_key === currentObligationKey
  )
  const hasCompleteEvidence = Object.values(evidence).every(value => String(value).trim())

  useEffect(() => {
    let active = true
    getStkAvailability()
      .then(result => {
        if (active) setAvailable(result.available === true)
      })
      .catch(requestError => {
        if (active) setError(requestError.message || 'Unable to check STK Push availability.')
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!effectiveFundKey || !effectiveMemberId) return undefined
    let active = true
    const timeout = window.setTimeout(() => {
      getStkRequests(fundType, effectiveFundKey, currentObligationKey || undefined)
        .then(result => {
          if (active) setRequestState({ key: requestKey, requests: result, loading: false })
        })
        .catch(requestError => {
          if (active) {
            setRequestState({ key: requestKey, requests: [], loading: false })
            setError(requestError.message || 'Unable to load payment request status.')
          }
        })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [currentObligationKey, effectiveFundKey, effectiveMemberId, fundType, requestKey])

  async function refreshRequests() {
    if (!effectiveFundKey || !effectiveMemberId) return
    const result = await getStkRequests(fundType, effectiveFundKey, currentObligationKey || undefined)
    setRequestState({ key: requestKey, requests: result, loading: false })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const result = await initiateStkPayment({
        fundType,
        fundKey: effectiveFundKey,
        memberUserId: role === 'treasurer' ? effectiveMemberId : undefined,
        amount,
        purpose: fundType === 'emergency' ? undefined : purpose,
        obligationKey: fundType === 'emergency' ? undefined : currentObligationKey,
      })
      setMessage(result.outcomeUnknown
        ? 'The provider response was inconclusive. The request remains pending; do not retry.'
        : result.existing
          ? 'An existing request is still unresolved. Investigate it before retrying.'
          : 'STK prompt requested. The payment will not affect balances until verified and posted.')
      if (result.request && result.request.obligation_key) {
        setObligationKey(result.request.obligation_key)
      }
      await refreshRequests()
    } catch (requestError) {
      setError(requestError.message || 'Unable to initiate STK Push.')
    } finally {
      setBusy(false)
    }
  }

  async function handleInvestigate(request) {
    setError('')
    setMessage('')
    setBusy(true)
    try {
      const currentEvidence = evidenceRequestId === request.id ? evidence : null
      const hasEvidence = currentEvidence && Object.values(currentEvidence).some(Boolean)
      const result = await investigateStkPayment(request.id, hasEvidence ? currentEvidence : null)
      setMessage(result.message || 'Payment investigation completed.')
      setEvidenceRequestId(result.evidenceRequired ? request.id : '')
      setEvidence(current => ({
        ...current,
        phoneNumber: current.phoneNumber || request.phone_number,
      }))
      await refreshRequests()
    } catch (requestError) {
      setError(requestError.message || 'Unable to investigate the payment.')
    } finally {
      setBusy(false)
    }
  }

  if (!canInitiate) return null

  return (
    <section className="payment-panel">
      <div className="payment-panel-heading">
        <div>
          <span>M-Pesa STK Push</span>
          <h2>Pay by phone</h2>
        </div>
        <span className={`payment-status-pill ${available ? 'is-available' : 'is-unavailable'}`}>
          {available ? 'Available' : 'Unavailable'}
        </span>
      </div>
      <p className="payment-panel-copy">
        STK receipts are recorded automatically; manual Till entry remains available.
      </p>
      {error && <p className="payment-alert payment-alert-error" role="alert">{error}</p>}
      {message && <p className="payment-alert payment-alert-info" role="status">{message}</p>}

      {role === 'treasurer' && !memberId && (
        <label className="payment-field">
          Member
          <select
            value={selectedMemberId}
            onChange={event => setSelectedMemberId(event.target.value)}
          >
            <option value="">Select member</option>
            {members.map(member => (
              <option key={member.id} value={member.id}>{member.fullName}</option>
            ))}
          </select>
        </label>
      )}

      {fundType === 'emergency' && (
        <label className="payment-field">
          Active emergency
          <select
            value={effectiveFundKey}
            onChange={event => setSelectedFundKey(event.target.value)}
            disabled={!fundOptions.some(option => option.status === 'active')}
            required
          >
            <option value="">Select an active emergency</option>
            {fundOptions.filter(option => option.status === 'active').map(option => (
              <option key={option.id} value={option.id}>{option.title}</option>
            ))}
          </select>
        </label>
      )}

      {fundType !== 'emergency' && (
        <form className="payment-form" onSubmit={handleSubmit}>
          <label className="payment-field">
            {purposeLabel || 'Purpose'}
            <input
              value={purpose}
              onChange={event => setPurpose(event.target.value)}
              required
              minLength="3"
              maxLength="200"
            />
          </label>
          <label className="payment-field">
            Obligation reference
            <input
              value={obligationKey}
              onChange={event => setObligationKey(event.target.value)}
              placeholder="For example, welfare-2026-10"
              required
              minLength="2"
              maxLength="120"
            />
          </label>
          <label className="payment-field">
            Amount (whole KSh)
            <input
              type="number"
              min={amountMinimum}
              max={Number.isFinite(amountLimit) && amountLimit > 0 ? amountLimit : undefined}
              step="1"
              value={amount}
              onChange={event => setAmount(event.target.value)}
              required
            />
          </label>
          <button
            className="payment-button"
            type="submit"
            disabled={!available || busy || loading || !effectiveMemberId || !effectiveFundKey || Boolean(pendingRequest) || currentObligation?.obligation_status === 'paid'}
          >
            {busy ? 'Sending…' : 'Send STK prompt'}
          </button>
        </form>
      )}

      {fundType === 'emergency' && (
        <form className="payment-form" onSubmit={handleSubmit}>
          <label className="payment-field">
            Amount (whole KSh)
            <input
              type="number"
              min={amountMinimum}
              max={Number.isFinite(amountLimit) && amountLimit > 0 ? amountLimit : undefined}
              step="1"
              value={amount}
              onChange={event => setAmount(event.target.value)}
              required
            />
          </label>
          <button
            className="payment-button"
            type="submit"
            disabled={!available || busy || loading || !effectiveMemberId || !effectiveFundKey || Boolean(pendingRequest) || currentObligation?.obligation_status === 'paid'}
          >
            {busy ? 'Sending…' : 'Send STK prompt'}
          </button>
        </form>
      )}

      {currentObligation?.obligation_status === 'paid' && !pendingRequest && (
        <p className="payment-alert payment-alert-info" role="status">
          This obligation has already been paid.
        </p>
      )}

      {latestRequest && !pendingRequest && (
        <div className="payment-request-card">
          <strong>Latest STK payment · {latestRequest.request_status}</strong>
          <span>Verification: {latestRequest.verification_status} · posting: {latestRequest.posting_status}</span>
          {latestRequest.actual_amount && <span>Verified amount: KSh {formatAmount(latestRequest.actual_amount)}</span>}
          {latestRequest.mpesa_reference && <span>M-Pesa receipt: <code>{latestRequest.mpesa_reference}</code></span>}
        </div>
      )}

      {pendingRequest && (
        <div className="payment-request-card">
          <strong>Existing request · {pendingRequest.request_status}</strong>
          <span>KSh {formatAmount(pendingRequest.amount_requested)} · attempt {pendingRequest.attempt}</span>
          <span>Verification: {pendingRequest.verification_status} · posting: {pendingRequest.posting_status}</span>
          {pendingRequest.mpesa_reference && <span>M-Pesa receipt: <code>{pendingRequest.mpesa_reference}</code></span>}
          {pendingRequest.checkout_request_id && <small>Checkout reference: {pendingRequest.checkout_request_id}</small>}
          {role === 'treasurer' && (
            <div className="payment-investigation">
              {evidenceRequestId === pendingRequest.id && (
                <div className="payment-form">
                  <label className="payment-field">Verified amount<input type="number" min="1" step="1" value={evidence.amount} onChange={event => setEvidence(current => ({ ...current, amount: event.target.value }))} /></label>
                  <label className="payment-field">M-Pesa receipt<input maxLength="100" value={evidence.mpesaReference} onChange={event => setEvidence(current => ({ ...current, mpesaReference: event.target.value }))} /></label>
                  <label className="payment-field">Payer phone<input value={evidence.phoneNumber} onChange={event => setEvidence(current => ({ ...current, phoneNumber: event.target.value }))} /></label>
                  <label className="payment-field">Transaction time<input type="datetime-local" value={evidence.transactionAt} onChange={event => setEvidence(current => ({ ...current, transactionAt: event.target.value }))} /></label>
                </div>
              )}
              <button
                type="button"
                className="payment-button payment-button-secondary"
                disabled={busy || (evidenceRequestId === pendingRequest.id && !hasCompleteEvidence)}
                onClick={() => handleInvestigate(pendingRequest)}
              >
                {busy ? 'Checking…' : evidenceRequestId === pendingRequest.id ? 'Verify with receipt details' : 'Investigate status'}
              </button>
            </div>
          )}
        </div>
      )}

      {loading && <p className="payment-muted">Loading request status…</p>}
    </section>
  )
}

export function PaymentReconciliationQueue({ user }) {
  const role = String(user?.role || '').toLowerCase().replace(/\s+/g, '')
  const [exceptions, setExceptions] = useState([])
  const [members, setMembers] = useState([])
  const [notes, setNotes] = useState({})
  const [memberIds, setMemberIds] = useState({})
  const [investigations, setInvestigations] = useState({})
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [investigatingId, setInvestigatingId] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!OFFICIAL_ROLES.includes(role)) return undefined
    let active = true
    async function load() {
      try {
        const exceptionResult = await getPaymentExceptions()
        if (!active) return
        setExceptions(exceptionResult)
        if (exceptionResult.some(exception => exception.exception_type === 'unmatched_till')) {
          setMembers(await getMembers())
        }
      } catch (requestError) {
        if (active) setError(requestError.message || 'Unable to load reconciliation exceptions.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    window.addEventListener('gcms:payment-reconciliation-updated', load)
    return () => {
      active = false
      window.removeEventListener('gcms:payment-reconciliation-updated', load)
    }
  }, [role])

  async function refresh() {
    const result = await getPaymentExceptions()
    setExceptions(result)
    if (result.some(exception => exception.exception_type === 'unmatched_till') && members.length === 0) {
      setMembers(await getMembers())
    }
  }

  async function investigate(exception, includeEvidence = false) {
    setError('')
    setMessage('')
    setInvestigatingId(exception.id)
    try {
      const evidence = investigations[exception.id]
      const result = await investigateStkPayment(
        exception.stk_request_id,
        includeEvidence ? evidence : null,
      )
      setMessage(result.message || 'Payment investigation completed.')
      if (result.evidenceRequired) {
        setInvestigations(current => ({
          ...current,
          [exception.id]: {
            amount: current[exception.id]?.amount || '',
            mpesaReference: current[exception.id]?.mpesaReference || '',
            phoneNumber: current[exception.id]?.phoneNumber || '',
            transactionAt: current[exception.id]?.transactionAt || '',
          },
        }))
      } else {
        await refresh()
      }
    } catch (requestError) {
      setError(requestError.message || 'Unable to investigate the payment.')
    } finally {
      setInvestigatingId('')
    }
  }

  async function resolve(exception, action) {
    setError('')
    setMessage('')
    setBusyId(exception.id)
    try {
      const result = await resolvePaymentException(exception.id, {
        action,
        note: notes[exception.id] || '',
        memberUserId: memberIds[exception.id] || undefined,
      })
      if (result.duplicate) {
        setError('That M-Pesa reference is already registered elsewhere. The entry remains unposted for review.')
      } else {
        setMessage('Reconciliation exception resolved.')
      }
      await refresh()
    } catch (requestError) {
      setError(requestError.message || 'Unable to resolve the exception.')
    } finally {
      setBusyId('')
    }
  }

  if (!OFFICIAL_ROLES.includes(role)) return null

  return (
    <section className="payment-panel payment-reconciliation">
      <div className="payment-panel-heading">
        <div><span>Treasurer review</span><h2>Payment reconciliation</h2></div>
        <span className="payment-status-pill">{exceptions.length} open</span>
      </div>
      {error && <p className="payment-alert payment-alert-error" role="alert">{error}</p>}
      {message && <p className="payment-alert payment-alert-info" role="status">{message}</p>}
      {loading ? <p className="payment-muted">Loading exceptions…</p> : exceptions.length === 0 ? (
        <p className="payment-muted">No payment exceptions need review.</p>
      ) : exceptions.map(exception => {
        const attempted = exception.details?.attempted
        const existing = exception.details?.existing
        const isTreasurer = role === 'treasurer'
        const isChairperson = role === 'chairperson'
        const canPostMismatch = isTreasurer && exception.exception_type === 'amount_mismatch'
        const canConfirmUnpaid = isTreasurer &&
          ['initiation_outcome_unknown', 'status_query_unavailable', 'status_unresolved'].includes(exception.exception_type)
        const canAssignTill = isChairperson && exception.exception_type === 'unmatched_till'
        const canDismiss = (isTreasurer || isChairperson) &&
          !exception.stk_request_id &&
          ['duplicate_mpesa_reference', 'historical_duplicate_reference'].includes(exception.exception_type)
        const canInvestigate = isTreasurer &&
          exception.stk_request_id &&
          ['status_query_unavailable', 'status_unresolved', 'callback_missing_success_verified'].includes(exception.exception_type)
        const formEvidence = investigations[exception.id]
        const hasCompleteEvidence = formEvidence &&
          Object.values(formEvidence).every(value => String(value).trim())
        const noteIsValid = (notes[exception.id] || '').trim().length >= 5
        return (
          <article className="payment-exception-card" key={exception.id}>
            <div className="payment-exception-heading">
              <strong>{exception.exception_type.replaceAll('_', ' ')}</strong>
              <span>{exception.fund_type} · {exception.member_name || attempted?.entered_member_name || 'Member not identified'}</span>
            </div>
            <p>
              Reference: {exception.normalized_mpesa_reference || 'not provided'}
              {exception.amount_requested && ` · Requested KSh ${formatAmount(exception.amount_requested)}`}
              {exception.actual_amount && ` · Verified KSh ${formatAmount(exception.actual_amount)}`}
              {attempted?.amount && ` · Till KSh ${formatAmount(attempted.amount)}`}
              {existing?.amount && ` · Existing record KSh ${formatAmount(existing.amount)}`}
            </p>
            {exception.details?.message && <p>{exception.details.message}</p>}
            {exception.stk_request_id && <small>STK request: {exception.stk_request_id}</small>}
            {canInvestigate && (
              <div className="payment-investigation">
                {formEvidence && (
                  <div className="payment-form">
                    <label className="payment-field">Verified amount<input required type="number" min="1" step="1" value={formEvidence.amount} onChange={event => setInvestigations(current => ({ ...current, [exception.id]: { ...current[exception.id], amount: event.target.value } }))} /></label>
                    <label className="payment-field">M-Pesa receipt<input required maxLength="100" value={formEvidence.mpesaReference} onChange={event => setInvestigations(current => ({ ...current, [exception.id]: { ...current[exception.id], mpesaReference: event.target.value } }))} /></label>
                    <label className="payment-field">Payer phone<input required value={formEvidence.phoneNumber} onChange={event => setInvestigations(current => ({ ...current, [exception.id]: { ...current[exception.id], phoneNumber: event.target.value } }))} /></label>
                    <label className="payment-field">Transaction time (EAT)<input required type="datetime-local" value={formEvidence.transactionAt} onChange={event => setInvestigations(current => ({ ...current, [exception.id]: { ...current[exception.id], transactionAt: event.target.value } }))} /></label>
                  </div>
                )}
                <button className="payment-button payment-button-secondary" type="button" disabled={investigatingId === exception.id || (Boolean(formEvidence) && !hasCompleteEvidence)} onClick={() => investigate(exception, Boolean(formEvidence))}>
                  {investigatingId === exception.id ? 'Checking…' : formEvidence ? 'Verify receipt and post' : 'Recheck Daraja status'}
                </button>
              </div>
            )}
            {(canPostMismatch || canConfirmUnpaid || canAssignTill || canDismiss) && (
              <div className="payment-resolution-form">
                {canAssignTill && (
                  <label className="payment-field">
                    Assign member
                    <select
                      value={memberIds[exception.id] || ''}
                      onChange={event => setMemberIds(current => ({ ...current, [exception.id]: event.target.value }))}
                    >
                      <option value="">Select approved member</option>
                      {members.map(member => <option key={member.id} value={member.id}>{member.fullName}</option>)}
                    </select>
                  </label>
                )}
                <label className="payment-field">
                  Review note
                  <textarea
                    rows="2"
                    minLength="5"
                    maxLength="1000"
                    value={notes[exception.id] || ''}
                    onChange={event => setNotes(current => ({ ...current, [exception.id]: event.target.value }))}
                    placeholder="Record the evidence checked and decision"
                  />
                </label>
                {canPostMismatch && <button className="payment-button" type="button" disabled={busyId === exception.id || !noteIsValid} onClick={() => resolve(exception, 'post_verified_amount')}>Approve and post verified amount</button>}
                {canConfirmUnpaid && <button className="payment-button" type="button" disabled={busyId === exception.id || !noteIsValid} onClick={() => resolve(exception, 'confirm_unpaid')}>Confirm unsuccessful after investigation</button>}
                {canAssignTill && <button className="payment-button" type="button" disabled={busyId === exception.id || !memberIds[exception.id] || !noteIsValid} onClick={() => resolve(exception, 'assign_unmatched_till')}>Authorize Till allocation</button>}
                {canDismiss && <button className="payment-button payment-button-secondary" type="button" disabled={busyId === exception.id || !noteIsValid} onClick={() => resolve(exception, 'dismiss_duplicate')}>Resolve duplicate</button>}
              </div>
            )}
          </article>
        )
      })}
    </section>
  )
}
