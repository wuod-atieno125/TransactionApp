import { ArrowUpRight, ShieldCheck, Users } from 'lucide-react'
import { formatCurrency } from '../../../shared/utils/formatCurrency.js'

function valueOrZero(value) {
  return Number(value || 0)
}

export default function WelfareSummary({ balance, statement, withdrawals = [] }) {
  const totalBalance = valueOrZero(balance?.balance)
  const totalContributions = valueOrZero(balance?.total_contributions)
  const personalBalance = valueOrZero(statement?.balance)
  const pendingWithdrawals = withdrawals.filter(item => item.status === 'pending').length
  const coverage = totalContributions > 0
    ? Math.min(100, Math.round((totalBalance / totalContributions) * 100))
    : 0

  return (
    <section className="welfare-overview" aria-label="Welfare fund overview">
      <div className="welfare-metric-grid">
        <article className="welfare-metric-card welfare-metric-card--primary">
          <span className="welfare-metric-label">Available welfare fund</span>
          <strong>{formatCurrency(totalBalance)}</strong>
          <small><ArrowUpRight size={14} /> Current collective balance</small>
        </article>
        <article className="welfare-metric-card">
          <span className="welfare-metric-label">Your welfare balance</span>
          <strong>{formatCurrency(personalBalance)}</strong>
          <small><ShieldCheck size={14} /> Your recorded share</small>
        </article>
        <article className="welfare-metric-card">
          <span className="welfare-metric-label">Active member support</span>
          <strong>{Number(balance?.active_member_count || 0).toLocaleString('en-KE')}</strong>
          <small><Users size={14} /> Active members supported · {coverage}% fund retention</small>
        </article>
        <article className="welfare-metric-card">
          <span className="welfare-metric-label">Requests in review</span>
          <strong>{pendingWithdrawals}</strong>
          <small>Withdrawal approvals pending</small>
        </article>
      </div>
    </section>
  )
}
