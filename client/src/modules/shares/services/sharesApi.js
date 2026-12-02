import { apiRequest } from '../../../shared/services/apiClient.js'

export async function getSharesStatement(memberId) {
  const result = await apiRequest(`/shares/members/${encodeURIComponent(memberId)}/statement`)
  return result.statement
}

export async function getAllSharesTransactions({ limit = 100, offset = 0 } = {}) {
  const query = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  return apiRequest(`/shares/transactions?${query}`)
}

export async function getSharesWithdrawalRequests() {
  const result = await apiRequest('/shares/withdrawal-requests')
  return result.requests || []
}

export async function getSharesWithdrawalReasons() {
  const result = await apiRequest('/shares/withdrawal-reasons')
  return result.reasons || []
}

export async function addSharesWithdrawalReason(label) {
  const result = await apiRequest('/shares/withdrawal-reasons', {
    method: 'POST',
    body: JSON.stringify({ label }),
  })
  return result.reason
}

export async function setSharesWithdrawalReasonActive(id, isActive) {
  const result = await apiRequest(`/shares/withdrawal-reasons/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  })
  return result.reason
}

export async function deleteSharesWithdrawalReason(id) {
  const result = await apiRequest(`/shares/withdrawal-reasons/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
  return result.reason
}

export async function recordSharesDeposit(details) {
  const result = await apiRequest('/shares/deposits', {
    method: 'POST',
    body: JSON.stringify(details),
  })
  return result.reconciliationRequired ? result : result.entry
}

export async function requestSharesWithdrawal(details) {
  const result = await apiRequest('/shares/withdrawal-requests', {
    method: 'POST',
    body: JSON.stringify(details),
  })
  return result.request
}

export async function decideSharesWithdrawal(id, approved) {
  const result = await apiRequest(
    `/shares/withdrawal-requests/${encodeURIComponent(id)}/decision`,
    {
      method: 'PATCH',
      body: JSON.stringify({ approved }),
    },
  )
  return result.request
}

export async function completeSharesWithdrawal(id, details) {
  const result = await apiRequest(
    `/shares/withdrawal-requests/${encodeURIComponent(id)}/complete`,
    {
      method: 'POST',
      body: JSON.stringify(details),
    },
  )
  return result.request
}
