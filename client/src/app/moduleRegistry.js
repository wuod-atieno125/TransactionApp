import { lazy } from 'react'

export const moduleRegistry = {
  dashboard: lazy(() => import('../modules/dashboard/pages/DashboardPage.jsx')),
  welfareContributions: lazy(() => import('../modules/welfare/pages/WelfareContributions.jsx')),
  shares: lazy(() => import('../modules/shares/pages/SharesPage.jsx')),
  members: lazy(() => import('../modules/members/pages/MembersPage.jsx')),
  approvals: lazy(() => import('../modules/approvals/pages/ApprovalsPage.jsx')),
  reports: lazy(() => import('../modules/reports/pages/ReportsPage.jsx')),
  settings: lazy(() => import('../modules/members/pages/SettingsPage.jsx')),
  calendar: lazy(() => import('../modules/calendar/pages/CalendarPage.jsx')),
  groupRules: lazy(() => import('../modules/group-rules/pages/GroupRulesPage.jsx')),
  meetings: lazy(() => import('../modules/meetings/pages/MeetingsPage.jsx')),
  minutes: lazy(() => import('../modules/meetings/pages/MeetingMinutesPage.jsx')),
  notifications: lazy(() => import('../modules/notifications/pages/NotificationsPage.jsx')),
  technicalAdmin: lazy(() => import('../modules/technical-administration/pages/TechnicalAdminPage.jsx')),
  auditLog: lazy(() => import('../modules/audit/pages/AuditLogPage.jsx')),
  fines: lazy(() => import('../modules/fines/pages/FinesPage.jsx')),
  emergencyContributions: lazy(() => import('../modules/emergency/pages/EmergencyContributionsPage.jsx')),
}
