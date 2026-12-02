import { apiRequest } from '../../../shared/services/apiClient.js'

export async function getEmergencyCampaigns() {
  const result = await apiRequest('/emergency-contributions')
  return result.campaigns || []
}

export async function createEmergencyCampaign(details) {
  const result = await apiRequest('/emergency-contributions', {
    method: 'POST',
    body: JSON.stringify(details),
  })
  return result.campaign
}

export async function activateEmergencyCampaign(id) {
  const result = await apiRequest(`/emergency-contributions/${encodeURIComponent(id)}/activate`, {
    method: 'PATCH',
  })
  return result.campaign
}

export async function updateEmergencyRequiredAmount(id, requiredAmount) {
  const result = await apiRequest(`/emergency-contributions/${encodeURIComponent(id)}/required-amount`, {
    method: 'PATCH',
    body: JSON.stringify({ requiredAmount }),
  })
  return result.campaign
}

export async function changeEmergencyStatus(id, status) {
  const result = await apiRequest(`/emergency-contributions/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  })
  return result.campaign
}

export async function recordEmergencyPayment(id, details) {
  const result = await apiRequest(`/emergency-contributions/${encodeURIComponent(id)}/payments`, {
    method: 'POST',
    body: JSON.stringify(details),
  })
  return result.reconciliationRequired ? result : result.payment
}

export async function getEmergencyPayments(id) {
  const result = await apiRequest(`/emergency-contributions/${encodeURIComponent(id)}/payments`)
  return result.payments || []
}

export async function correctEmergencyPayment(paymentId, details) {
  const result = await apiRequest(`/emergency-contributions/payments/${encodeURIComponent(paymentId)}`, {
    method: 'PATCH',
    body: JSON.stringify(details),
  })
  return result.payment
}
