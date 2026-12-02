import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin } from 'lucide-react'
import FeaturePage from '../../../shared/components/FeaturePage.jsx'
import { getEmergencyCampaigns } from '../../emergency/services/emergencyApi.js'
import { getMeetings, getNextMeeting } from '../../meetings/services/meetingsService.js'
import './calendar.css'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_MS = 24 * 60 * 60 * 1000

function getNairobiDateParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))

  return {
    year: Number(values.year),
    month: Number(values.month) - 1,
    day: Number(values.day),
  }
}

function toDateKey(year, month, day) {
  const date = new Date(Date.UTC(year, month, day))
  const dateYear = date.getUTCFullYear()
  const dateMonth = String(date.getUTCMonth() + 1).padStart(2, '0')
  const dateDay = String(date.getUTCDate()).padStart(2, '0')
  return `${dateYear}-${dateMonth}-${dateDay}`
}

function toNairobiDateKey(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const { year, month, day } = getNairobiDateParts(date)
  return toDateKey(year, month, day)
}

function getDeadlineDateKey(value) {
  if (typeof value !== 'string') return ''
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/)
  if (!match) return ''

  const date = new Date(`${match[1]}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? '' : match[1]
}

function getMonthCells(year, month) {
  const firstDay = new Date(Date.UTC(year, month, 1))
  const gridStart = Date.UTC(year, month, 1 - firstDay.getUTCDay())

  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart + index * DAY_MS)
    return {
      dateKey: toDateKey(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month,
    }
  })
}

function formatMonth(year, month) {
  return new Intl.DateTimeFormat('en-KE', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month, 1)))
}

function formatSelectedDate(dateKey) {
  const date = new Date(`${dateKey}T00:00:00Z`)
  return new Intl.DateTimeFormat('en-KE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
}

function formatMeetingTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  return new Intl.DateTimeFormat('en-KE', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Africa/Nairobi',
  }).format(date)
}

function getMeetingDate(meeting) {
  return meeting?.startsAt ?? meeting?.starts_at ?? meeting?.date ?? ''
}

function getMeeting(payload) {
  return payload?.meeting ?? payload?.nextMeeting ?? payload?.next_meeting ?? null
}

function getFailureMessage(result, source) {
  if (result.status === 'fulfilled') return ''
  const message = result.reason instanceof Error ? result.reason.message : 'Unexpected error.'
  return `${source}: ${message}`
}

export default function CalendarPage() {
  const todayKey = useMemo(() => toNairobiDateKey(new Date()), [])
  const todayParts = useMemo(() => getNairobiDateParts(new Date()), [])
  const [visibleMonth, setVisibleMonth] = useState({
    year: todayParts.year,
    month: todayParts.month,
  })
  const [selectedDate, setSelectedDate] = useState(todayKey)
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    async function loadCalendarEvents() {
      const results = await Promise.allSettled([
        getMeetings(),
        getNextMeeting(),
        getEmergencyCampaigns(),
      ])
      if (!active) return

      const [pastMeetings, nextMeeting, campaigns] = results
      const loadedEvents = []

      if (pastMeetings.status === 'fulfilled') {
        for (const meeting of pastMeetings.value) {
          const startsAt = getMeetingDate(meeting)
          const dateKey = toNairobiDateKey(startsAt)
          if (!dateKey) continue

          loadedEvents.push({
            id: `meeting:${meeting.id}`,
            type: 'meeting',
            title: meeting.title || 'Group meeting',
            dateKey,
            startsAt,
            location: meeting.location || '',
          })
        }
      }

      if (nextMeeting.status === 'fulfilled') {
        const meeting = getMeeting(nextMeeting.value)
        const startsAt = getMeetingDate(meeting)
        const dateKey = toNairobiDateKey(startsAt)
        if (meeting && dateKey) {
          loadedEvents.push({
            id: `meeting:${meeting.id}`,
            type: 'meeting',
            title: meeting.title || 'Group meeting',
            dateKey,
            startsAt,
            location: meeting.location || '',
          })
        }
      }

      if (campaigns.status === 'fulfilled') {
        for (const campaign of campaigns.value) {
          if (campaign.status !== 'active') continue
          const dateKey = getDeadlineDateKey(campaign.deadline)
          if (!dateKey) continue

          loadedEvents.push({
            id: `deadline:${campaign.id}`,
            type: 'deadline',
            title: campaign.title || 'Emergency contribution deadline',
            dateKey,
          })
        }
      }

      const failures = [
        getFailureMessage(pastMeetings, 'Past meetings'),
        getFailureMessage(nextMeeting, 'Upcoming meeting'),
        getFailureMessage(campaigns, 'Emergency deadlines'),
      ].filter(Boolean)

      setEvents(loadedEvents.sort((a, b) => {
        const dateDifference = a.dateKey.localeCompare(b.dateKey)
        if (dateDifference) return dateDifference
        return (a.startsAt ? new Date(a.startsAt).getTime() : 0) -
          (b.startsAt ? new Date(b.startsAt).getTime() : 0)
      }))
      setError(failures.length ? `Some calendar information could not be loaded. ${failures.join(' ')}` : '')
      setLoading(false)
    }

    loadCalendarEvents()

    return () => {
      active = false
    }
  }, [])

  const eventsByDate = useMemo(() => {
    const byDate = new Map()
    for (const event of events) {
      const dayEvents = byDate.get(event.dateKey) || []
      dayEvents.push(event)
      byDate.set(event.dateKey, dayEvents)
    }
    return byDate
  }, [events])

  const cells = useMemo(
    () => getMonthCells(visibleMonth.year, visibleMonth.month),
    [visibleMonth],
  )
  const selectedEvents = eventsByDate.get(selectedDate) || []

  function moveMonth(amount) {
    const newMonth = new Date(Date.UTC(
      visibleMonth.year,
      visibleMonth.month + amount,
      1,
    ))
    const year = newMonth.getUTCFullYear()
    const month = newMonth.getUTCMonth()

    setVisibleMonth({ year, month })
    setSelectedDate(toDateKey(year, month, 1))
  }

  function goToToday() {
    setVisibleMonth({ year: todayParts.year, month: todayParts.month })
    setSelectedDate(todayKey)
  }

  return (
    <FeaturePage
      title="Group calendar"
      description="Keep track of scheduled meetings and active emergency contribution deadlines."
      className="calendar-page"
      actions={
        <div className="calendar-month-controls" aria-label="Calendar navigation">
          <button
            type="button"
            className="calendar-icon-button"
            aria-label="Previous month"
            onClick={() => moveMonth(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <button type="button" className="feature-button calendar-today-button" onClick={goToToday}>
            Today
          </button>
          <button
            type="button"
            className="calendar-icon-button"
            aria-label="Next month"
            onClick={() => moveMonth(1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      }
    >
      {error && <div className="feature-error" role="alert">{error}</div>}

      <section className="feature-card calendar-card" aria-label="Monthly calendar">
        <div className="calendar-heading">
          <h2>{formatMonth(visibleMonth.year, visibleMonth.month)}</h2>
          <div className="calendar-legend" aria-label="Event types">
            <span><i className="calendar-dot calendar-dot--meeting" />Meeting</span>
            <span><i className="calendar-dot calendar-dot--deadline" />Emergency deadline</span>
          </div>
        </div>

        <div className="calendar-weekdays" aria-hidden="true">
          {WEEKDAYS.map(day => <span key={day}>{day}</span>)}
        </div>
        <div className="calendar-grid" role="group" aria-label={formatMonth(visibleMonth.year, visibleMonth.month)}>
          {cells.map(cell => {
            const dayEvents = eventsByDate.get(cell.dateKey) || []
            const selected = cell.dateKey === selectedDate
            const isToday = cell.dateKey === todayKey
            const eventTypes = [...new Set(dayEvents.map(event => event.type))]

            return (
              <button
                key={cell.dateKey}
                type="button"
                className={[
                  'calendar-day',
                  cell.inMonth ? '' : 'calendar-day--other-month',
                  selected ? 'calendar-day--selected' : '',
                  isToday ? 'calendar-day--today' : '',
                ].filter(Boolean).join(' ')}
                aria-label={`${formatSelectedDate(cell.dateKey)}${dayEvents.length ? `, ${dayEvents.length} event${dayEvents.length === 1 ? '' : 's'}` : ''}`}
                aria-pressed={selected}
                aria-current={isToday ? 'date' : undefined}
                disabled={!cell.inMonth}
                onClick={() => setSelectedDate(cell.dateKey)}
              >
                <span className="calendar-day-number">{cell.day}</span>
                {eventTypes.length > 0 && (
                  <span className="calendar-day-events" aria-hidden="true">
                    {eventTypes.map(type => (
                      <i
                        key={type}
                        className={`calendar-dot calendar-dot--${type}`}
                      />
                    ))}
                    <small>{dayEvents.length}</small>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </section>

      <section className="feature-card calendar-agenda" aria-live="polite">
        <div className="calendar-agenda-heading">
          <div>
            <p className="calendar-eyebrow">Selected day</p>
            <h2>{formatSelectedDate(selectedDate)}</h2>
          </div>
          {loading && <span className="calendar-loading">Loading events…</span>}
        </div>

        {!loading && selectedEvents.length === 0 && (
          <p className="calendar-empty">No meetings or emergency deadlines scheduled for this day.</p>
        )}

        <div className="calendar-event-list">
          {selectedEvents.map(event => (
            <article key={event.id} className={`calendar-event calendar-event--${event.type}`}>
              <span className={`calendar-event-icon calendar-event-icon--${event.type}`}>
                {event.type === 'meeting' ? <CalendarDays size={18} /> : <Clock3 size={18} />}
              </span>
              <div className="calendar-event-copy">
                <span className="calendar-event-type">
                  {event.type === 'meeting' ? 'Meeting' : 'Emergency deadline'}
                </span>
                <h3>{event.title}</h3>
                {event.type === 'meeting' && (
                  <div className="calendar-event-details">
                    {event.startsAt && (
                      <span><Clock3 size={14} />{formatMeetingTime(event.startsAt)} · Africa/Nairobi</span>
                    )}
                    {event.location && <span><MapPin size={14} />{event.location}</span>}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
    </FeaturePage>
  )
}
