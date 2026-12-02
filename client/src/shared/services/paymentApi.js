import { apiRequest } from './apiClient.js'

export async function getStkAvailability() {
  return apiRequest('/payments/availability')
}

export async function initiateStkPayment(details) {
  return apiRequest('/payments/stk', {
    method: 'POST',
    body: JSON.stringify(details),
  })
}

export async function getStkRequests(fundType, fundKey, obligationKey) {
  const query = new URLSearchParams({ fundType, fundKey })
  if (obligationKey) query.set('obligationKey', obligationKey)
  const result = await apiRequest(`/payments/requests?${query}`)
  return result.requests || []
}

export async function investigateStkPayment(id, evidence) {
  return apiRequest(`/payments/requests/${encodeURIComponent(id)}/investigate`, {
    method: 'POST',
    body: JSON.stringify(evidence ? { evidence } : {}),
  })
}

export async function getPaymentExceptions() {
  const result = await apiRequest('/payments/reconciliation')
  return result.exceptions || []
}

export async function resolvePaymentException(id, details) {
  return apiRequest(`/payments/reconciliation/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    body: JSON.stringify(details),
  })
}

export function notifyPaymentReconciliationUpdated() {
  window.dispatchEvent(new Event('gcms:payment-reconciliation-updated'))
}
