import { useEffect, useRef, useState } from 'react'

const WARNING_LEAD_MS = 2 * 60 * 1000

export default function SessionTimeout({
  userId,
  expiresAt,
  onExtend,
  onLogout,
  onExpire,
  loggingOut = false,
}) {
  const callbacksRef = useRef({ onExtend, onExpire })
  const [warning, setWarning] = useState(false)
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const [extending, setExtending] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    callbacksRef.current = { onExtend, onExpire }
  }, [onExtend, onExpire])

  useEffect(() => {
    const deadline = Number(expiresAt)
    let expired = false

    function updateExpirationState() {
      const remaining = deadline - Date.now()

      if (remaining <= 0) {
        if (!expired) {
          expired = true
          callbacksRef.current.onExpire()
        }
        return
      }

      if (remaining <= WARNING_LEAD_MS) {
        setWarning(true)
        setRemainingSeconds(Math.ceil(remaining / 1000))
      } else {
        setWarning(false)
        setRemainingSeconds(0)
      }
    }

    if (!Number.isFinite(deadline)) {
      callbacksRef.current.onExpire()
      return undefined
    }

    updateExpirationState()
    const intervalId = window.setInterval(updateExpirationState, 1000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [userId, expiresAt])

  async function extendSession() {
    setExtending(true)
    setError('')
    try {
      const extended = await callbacksRef.current.onExtend()
      if (!extended) {
        setError('Your session could not be extended. Please log in again.')
        return
      }
      setWarning(false)
      setRemainingSeconds(0)
    } catch (extendError) {
      setError(extendError.message || 'Unable to extend your session.')
    } finally {
      setExtending(false)
    }
  }

  if (!warning) return null

  const minutes = Math.floor(remainingSeconds / 60)
  const seconds = String(remainingSeconds % 60).padStart(2, '0')

  return (
    <div className="session-timeout-backdrop">
      <section
        className="session-timeout-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="session-timeout-title"
        aria-describedby="session-timeout-message"
      >
        <h2 id="session-timeout-title">Session ending soon</h2>
        <p id="session-timeout-message">
          Your session will expire in {minutes}:{seconds}. Extend it to keep working, or log out now.
        </p>
        {error && <p className="session-timeout-error" role="alert">{error}</p>}
        <div className="session-timeout-actions">
          <button type="button" className="secondary-button" onClick={onLogout} disabled={loggingOut}>
            {loggingOut ? 'Logging out…' : 'Log out'}
          </button>
          <button type="button" className="primary-button" onClick={extendSession} disabled={extending}>
            {extending ? 'Extending…' : 'Extend session'}
          </button>
        </div>
      </section>
    </div>
  )
}
