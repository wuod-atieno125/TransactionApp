import { useEffect, useState } from 'react'
import { CalendarDays, Landmark, ReceiptText, Siren, UsersRound } from 'lucide-react'
import PageHeader from '../../../shared/components/PageHeader.jsx'
import { PaymentReconciliationQueue, StkPushPanel } from '../../../shared/components/PaymentPanels.jsx'
import { notifyPaymentReconciliationUpdated } from '../../../shared/services/paymentApi.js'
import { formatCurrency } from '../../../shared/utils/formatCurrency.js'
import { getMembers } from '../../members/services/memberService.js'
import {
  activateEmergencyCampaign,
  changeEmergencyStatus,
  correctEmergencyPayment,
  createEmergencyCampaign,
  getEmergencyCampaigns,
  getEmergencyPayments,
  recordEmergencyPayment,
  updateEmergencyRequiredAmount,
} from '../services/emergencyApi.js'
import '../emergency.css'

function formatDate(value) {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' })
    .format(new Date(value))
}

function formatMethod(value) {
  return value === 'cash' ? 'Cash' : value === 'mpesa' ? 'M-Pesa' : '—'
}

export default function EmergencyContributionsPage({ user }) {
  const role = String(user?.role || '').toLowerCase().replace(/\s+/g, '')
  const [campaigns, setCampaigns] = useState([])
  const [members, setMembers] = useState([])
  const [payments, setPayments] = useState([])
  const [selectedCampaignId, setSelectedCampaignId] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [campaignForm, setCampaignForm] = useState({
    title: '',
    purpose: '',
    requiredAmount: '',
    deadline: '',
  })
  const [paymentForm, setPaymentForm] = useState({
    memberUserId: '',
    amount: '',
    paymentMethod: '',
    mpesaReference: '',
    notes: '',
  })
  const [correctionForm, setCorrectionForm] = useState({
    contributionId: '',
    amount: '',
    paymentMethod: '',
    mpesaReference: '',
    reason: '',
  })

  const canManageCampaign = role === 'chairperson'
  const canRecordPayment = role === 'treasurer'
  const canViewAll = ['treasurer', 'chairperson', 'secretary'].includes(role)

  async function reload() {
    const result = await getEmergencyCampaigns()
    setCampaigns(result)
    setSelectedCampaignId(current => current || result[0]?.id || '')
  }

  useEffect(() => {
    let active = true
    Promise.all([
      getEmergencyCampaigns(),
      canViewAll ? getMembers() : Promise.resolve([]),
    ]).then(([campaignResult, memberResult]) => {
      if (!active) return
      setCampaigns(campaignResult)
      setSelectedCampaignId(campaignResult[0]?.id || '')
      setMembers(memberResult)
    }).catch(requestError => {
      if (active) setError(requestError.message || 'Unable to load emergency contributions.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [canViewAll])

  useEffect(() => {
    if (!selectedCampaignId) {
      return
    }
    let active = true
    getEmergencyPayments(selectedCampaignId)
      .then(result => { if (active) setPayments(result) })
      .catch(requestError => { if (active) setError(requestError.message || 'Unable to load emergency payments.') })
    return () => { active = false }
  }, [selectedCampaignId])

  async function handleCreate(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await createEmergencyCampaign(campaignForm)
      setCampaignForm({ title: '', purpose: '', requiredAmount: '', deadline: '' })
      await reload()
      setSuccess('Emergency campaign saved as Draft.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to create the emergency campaign.')
    } finally {
      setBusy(false)
    }
  }

  async function handleActivate(campaign) {
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await activateEmergencyCampaign(campaign.id)
      await reload()
      setSuccess('Emergency campaign activated and announced.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to activate the emergency campaign.')
    } finally {
      setBusy(false)
    }
  }

  async function handleStatus(campaign, status) {
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await changeEmergencyStatus(campaign.id, status)
      await reload()
      setSuccess(`Emergency campaign ${status}.`)
    } catch (requestError) {
      setError(requestError.message || 'Unable to update the emergency status.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRequiredAmount(campaign) {
    const value = window.prompt('Enter the new required contribution amount', campaign.required_amount)
    if (!value) return
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await updateEmergencyRequiredAmount(campaign.id, value)
      await reload()
      setSuccess('Required contribution amount updated and members notified.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to update the required amount.')
    } finally {
      setBusy(false)
    }
  }

  async function handlePayment(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      const result = await recordEmergencyPayment(selectedCampaignId, paymentForm)
      if (result.reconciliationRequired) {
        notifyPaymentReconciliationUpdated()
        setSuccess('Payment was not added to the emergency balance. It has been sent to reconciliation for review.')
        return
      }
      setPaymentForm({ memberUserId: '', amount: '', paymentMethod: '', mpesaReference: '', notes: '' })
      await reload()
      setPayments(await getEmergencyPayments(selectedCampaignId))
      setSuccess('Emergency contribution payment recorded.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to record the emergency payment.')
    } finally {
      setBusy(false)
    }
  }

  async function submitCorrection(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await correctEmergencyPayment(correctionForm.contributionId, {
        amount: correctionForm.amount,
        paymentMethod: correctionForm.paymentMethod,
        mpesaReference: correctionForm.mpesaReference,
        reason: correctionForm.reason,
      })
      setCorrectionForm({ contributionId: '', amount: '', paymentMethod: '', mpesaReference: '', reason: '' })
      setPayments(await getEmergencyPayments(selectedCampaignId))
      await reload()
      setSuccess('Emergency payment corrected and the member notified.')
    } catch (requestError) {
      setError(requestError.message || 'Unable to correct the emergency payment.')
    } finally {
      setBusy(false)
    }
  }

  const activeCampaigns = campaigns.filter(campaign => campaign.status === 'active')
  const totalCollected = campaigns.reduce(
    (sum, campaign) => sum + Number(campaign.dashboard?.total_collected || 0),
    0,
  )
  const totalOutstanding = campaigns.reduce(
    (sum, campaign) => sum + Number(campaign.dashboard?.outstanding_amount || 0),
    0,
  )
  const totalFulfilled = campaigns.reduce(
    (sum, campaign) => sum + Number(campaign.dashboard?.paid_count || 0),
    0,
  )
  const myEmergencySummary = role === 'member'
    ? campaigns.reduce((summary, campaign) => ({
        contributed: summary.contributed + Number(campaign.my_contribution || 0),
        extra: summary.extra + Number(campaign.my_extra || 0),
        outstanding: summary.outstanding + Number(campaign.my_outstanding || 0),
      }), { contributed: 0, extra: 0, outstanding: 0 })
    : null

  return (
    <main className="emergency-module">
      <PageHeader
        eyebrow="DEDICATED EMERGENCY REGISTER"
        title="Emergency Contributions"
      />
      {error && <p className="emergency-alert emergency-alert-error" role="alert">{error}</p>}
      {success && <p className="emergency-alert emergency-alert-success" role="status">{success}</p>}

      <section className="emergency-overview" aria-label="Emergency contribution overview">
        <article>
          <span className="emergency-stat-icon emergency-stat-icon-red"><Siren size={19} /></span>
          <div><span>Active campaigns</span><strong>{activeCampaigns.length}</strong></div>
        </article>
        <article>
          <span className="emergency-stat-icon emergency-stat-icon-green"><Landmark size={19} /></span>
          <div><span>Total collected</span><strong>{formatCurrency(totalCollected)}</strong></div>
        </article>
        <article>
          <span className="emergency-stat-icon emergency-stat-icon-orange"><ReceiptText size={19} /></span>
          <div><span>Outstanding</span><strong>{formatCurrency(totalOutstanding)}</strong></div>
        </article>
        <article>
          <span className="emergency-stat-icon emergency-stat-icon-blue"><UsersRound size={19} /></span>
          <div><span>Members fulfilled</span><strong>{totalFulfilled}</strong></div>
        </article>
      </section>

      {role === 'member' && (
        <section className="emergency-member-summary" aria-label="Your individual emergency contributions">
          <div>
            <span>Your total paid</span>
            <strong>{formatCurrency(myEmergencySummary.contributed)}</strong>
          </div>
          <div>
            <span>Your voluntary extra</span>
            <strong>{formatCurrency(myEmergencySummary.extra)}</strong>
          </div>
          <div>
            <span>Your outstanding amount</span>
            <strong>{formatCurrency(myEmergencySummary.outstanding)}</strong>
          </div>
        </section>
      )}

      <StkPushPanel
        user={user}
        fundType="emergency"
        fundOptions={campaigns}
        members={members}
      />

      {canManageCampaign && (
        <section className="emergency-panel emergency-create-panel">
          <div className="emergency-panel-heading">
            <div><span>Campaign setup</span><h2>Create emergency campaign</h2></div>
          </div>
          <form className="emergency-form" onSubmit={handleCreate}>
            <label>Emergency title<input required maxLength="160" value={campaignForm.title} onChange={event => setCampaignForm(current => ({ ...current, title: event.target.value }))} /></label>
            <label>Purpose<textarea required maxLength="1000" rows="3" value={campaignForm.purpose} onChange={event => setCampaignForm(current => ({ ...current, purpose: event.target.value }))} /></label>
            <label>Required amount per member<input type="number" min="0.01" step="0.01" required value={campaignForm.requiredAmount} onChange={event => setCampaignForm(current => ({ ...current, requiredAmount: event.target.value }))} /></label>
            <label>Deadline (optional)<input type="date" value={campaignForm.deadline} onChange={event => setCampaignForm(current => ({ ...current, deadline: event.target.value }))} /></label>
            <button className="emergency-button emergency-button-primary" disabled={busy} type="submit">{busy ? 'Saving…' : 'Save draft'}</button>
          </form>
        </section>
      )}

      {canRecordPayment && (
        <section className="emergency-panel emergency-record-panel">
          <div className="emergency-panel-heading">
            <div><span>Treasurer recording</span><h2>Record emergency payment</h2></div>
          </div>
          <form className="emergency-form" onSubmit={handlePayment}>
            <label>Active emergency<select required value={selectedCampaignId} onChange={event => setSelectedCampaignId(event.target.value)} disabled={loading}>
              <option value="">Select emergency</option>
              {activeCampaigns.map(campaign => <option key={campaign.id} value={campaign.id}>{campaign.title}</option>)}
            </select></label>
            <label>Member<select required value={paymentForm.memberUserId} onChange={event => setPaymentForm(current => ({ ...current, memberUserId: event.target.value }))}>
              <option value="">Select member</option>
              {members.map(member => <option key={member.id} value={member.id}>{member.fullName}</option>)}
            </select></label>
            <label>Payment method<select required value={paymentForm.paymentMethod} onChange={event => setPaymentForm(current => ({ ...current, paymentMethod: event.target.value, mpesaReference: '' }))}>
              <option value="">Select method</option><option value="cash">Cash</option><option value="mpesa">M-Pesa</option>
            </select></label>
            <label>Amount received<input type="number" min="0.01" step="0.01" required value={paymentForm.amount} onChange={event => setPaymentForm(current => ({ ...current, amount: event.target.value }))} /></label>
            {paymentForm.paymentMethod === 'mpesa' && <label>M-Pesa reference<input required maxLength="100" value={paymentForm.mpesaReference} onChange={event => setPaymentForm(current => ({ ...current, mpesaReference: event.target.value }))} /></label>}
            <label>Notes (optional)<input maxLength="1000" value={paymentForm.notes} onChange={event => setPaymentForm(current => ({ ...current, notes: event.target.value }))} /></label>
            <button className="emergency-button emergency-button-primary" disabled={busy || !selectedCampaignId} type="submit">{busy ? 'Recording…' : 'Record payment'}</button>
          </form>
        </section>
      )}

      <section className="emergency-panel">
        <div className="emergency-panel-heading">
          <div><span>Collection status</span><h2>Emergency campaigns</h2></div>
        </div>
        {loading ? <p>Loading campaigns…</p> : campaigns.length === 0 ? <p>No emergency campaigns have been created.</p> : (
          <div className="emergency-campaign-list">
            {campaigns.map(campaign => (
              <article className="emergency-campaign-card" key={campaign.id}>
                <div className="emergency-campaign-heading">
                  <div><h3>{campaign.title}</h3><p>{campaign.purpose}</p></div>
                  <span className={`emergency-status emergency-status-${campaign.status}`}>{campaign.status}</span>
                </div>
                <dl className="emergency-dashboard">
                  <div><dt>Required / member</dt><dd>{formatCurrency(campaign.required_amount)}</dd></div>
                  <div><dt>Total expected</dt><dd>{formatCurrency(campaign.dashboard.total_expected)}</dd></div>
                  <div><dt>Total collected</dt><dd>{formatCurrency(campaign.dashboard.total_collected)}</dd></div>
                  <div><dt>Fulfilled</dt><dd>{campaign.dashboard.paid_count}</dd></div>
                  <div><dt>Not fulfilled</dt><dd>{campaign.dashboard.not_paid_count}</dd></div>
                  <div><dt>Outstanding</dt><dd>{formatCurrency(campaign.dashboard.outstanding_amount)}</dd></div>
                  <div><dt>Voluntary extra</dt><dd>{formatCurrency(campaign.dashboard.voluntary_extra)}</dd></div>
                  <div><dt>Progress</dt><dd>{campaign.dashboard.progress_percent}%</dd></div>
                </dl>
                <div className="emergency-progress"><span style={{ width: `${campaign.dashboard.progress_percent}%` }} /></div>
                {role === 'member' && (
                  <p className="emergency-own-status">
                    Your status: <strong>{String(campaign.my_status).replaceAll('_', ' ')}</strong>
                    {' · '}Contributed {formatCurrency(campaign.my_contribution)}
                    {' · '}Extra {formatCurrency(campaign.my_extra)}
                    {' · '}Outstanding {formatCurrency(campaign.my_outstanding)}
                  </p>
                )}
                {canManageCampaign && (
                  <div className="emergency-actions">
                    {campaign.status === 'draft' && <button className="emergency-button emergency-button-primary" type="button" disabled={busy} onClick={() => handleActivate(campaign)}>Activate</button>}
                    {['draft', 'active'].includes(campaign.status) && <button className="emergency-button emergency-button-secondary" type="button" disabled={busy} onClick={() => handleRequiredAmount(campaign)}>Change required amount</button>}
                    {campaign.status === 'active' && <><button className="emergency-button emergency-button-secondary" type="button" disabled={busy} onClick={() => handleStatus(campaign, 'completed')}>Complete</button><button className="emergency-button emergency-button-danger" type="button" disabled={busy} onClick={() => handleStatus(campaign, 'closed')}>Close</button></>}
                    {campaign.status === 'completed' && <button className="emergency-button emergency-button-danger" type="button" disabled={busy} onClick={() => handleStatus(campaign, 'closed')}>Close</button>}
                  </div>
                )}
                {campaign.deadline && <p className="emergency-deadline"><CalendarDays size={15} /> Deadline: {formatDate(campaign.deadline)}</p>}
              </article>
            ))}
          </div>
        )}
      </section>

      {canViewAll && (
        <section className="emergency-panel">
          <div className="emergency-panel-heading">
            <div><span>Financial history</span><h2>Complete payment records</h2></div>
          </div>
          <label className="emergency-campaign-selector">Select campaign<select value={selectedCampaignId} onChange={event => setSelectedCampaignId(event.target.value)}>
            <option value="">Select campaign</option>
            {campaigns.map(campaign => <option key={campaign.id} value={campaign.id}>{campaign.title}</option>)}
          </select></label>
          {payments.length === 0 ? <p>No emergency payments recorded.</p> : (
            <div className="emergency-table-wrap"><table className="emergency-table">
              <thead><tr><th>Member</th><th>Amount</th><th>Required at payment</th><th>Method</th><th>Reference</th><th>Recorded</th><th>Recorded by</th>{canRecordPayment && <th>Correction</th>}</tr></thead>
              <tbody>{payments.map(payment => (
                <tr key={payment.id}>
                  <td>{payment.member_name}</td><td>{formatCurrency(payment.amount)}</td><td>{formatCurrency(payment.required_amount_at_time)}</td>
                  <td>{formatMethod(payment.payment_method)}</td><td>{payment.mpesa_reference || '—'}</td>
                  <td>{formatDate(payment.recorded_at)}</td><td>{payment.recorded_by_name || '—'}</td>
                  {canRecordPayment && <td><button className="emergency-button emergency-button-secondary" type="button" onClick={() => setCorrectionForm({ contributionId: payment.id, amount: payment.amount, paymentMethod: payment.payment_method, mpesaReference: payment.mpesa_reference || '', reason: '' })}>Correct</button></td>}
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {canRecordPayment && correctionForm.contributionId && (
            <form className="emergency-form emergency-correction" onSubmit={submitCorrection}>
              <h3>Audit payment correction</h3>
              <label>Corrected amount<input type="number" min="0.01" step="0.01" required value={correctionForm.amount} onChange={event => setCorrectionForm(current => ({ ...current, amount: event.target.value }))} /></label>
              <label>Payment method<select required value={correctionForm.paymentMethod} onChange={event => setCorrectionForm(current => ({ ...current, paymentMethod: event.target.value, mpesaReference: '' }))}><option value="">Select method</option><option value="cash">Cash</option><option value="mpesa">M-Pesa</option></select></label>
              {correctionForm.paymentMethod === 'mpesa' && <label>M-Pesa reference<input required maxLength="100" value={correctionForm.mpesaReference} onChange={event => setCorrectionForm(current => ({ ...current, mpesaReference: event.target.value }))} /></label>}
              <label>Correction reason<textarea required minLength="3" maxLength="1000" rows="3" value={correctionForm.reason} onChange={event => setCorrectionForm(current => ({ ...current, reason: event.target.value }))} /></label>
              <button className="emergency-button emergency-button-primary" disabled={busy} type="submit">Save correction</button>
              <button className="emergency-button emergency-button-secondary" type="button" onClick={() => setCorrectionForm({ contributionId: '', amount: '', paymentMethod: '', mpesaReference: '', reason: '' })}>Cancel</button>
            </form>
          )}
        </section>
      )}
      <PaymentReconciliationQueue user={user} />
    </main>
  )
}
