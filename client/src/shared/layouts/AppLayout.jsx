import { useState } from 'react'
import Sidebar from './Sidebar.jsx'
import Topbar from './Topbar.jsx'

const titles = {
  dashboard: 'Overview',
  welfareContributions: 'Welfare transaction records',
  shares: 'Shares Management',
  members: 'Members',
  approvals: 'Approvals',
  reports: 'Reports',
  settings: 'Settings',
  calendar: 'Calendar',
  groupRules: 'Group rules',
  meetings: 'Meetings',
  minutes: 'Meeting minutes',
  notifications: 'Notifications',
  technicalAdmin: 'Technical Administration',
  auditLog: 'Audit Log Report',
  emergencyContributions: 'Emergency Contributions',
  fines: 'Fines and penalties',
}

export default function AppLayout({
  page,
  user,
  onNavigate,
  onLogout,
  loggingOut = false,
  children,
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  return (
    <div className="app-shell" data-page={page}>
      {mobileNavOpen && (
        <button
          className="sidebar-backdrop"
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setMobileNavOpen(false)}
        />
      )}
      <Sidebar
        page={page}
        user={user}
        onLogout={onLogout}
        loggingOut={loggingOut}
        onNavigate={onNavigate}
        onClose={() => setMobileNavOpen(false)}
        mobileOpen={mobileNavOpen}
      />
      <main className="main-area">
        <Topbar
          title={titles[page] || 'Workspace'}
          user={user}
          onNavigate={onNavigate}
          page={page}
          onMenuClick={() => setMobileNavOpen(open => !open)}
        />
        <div className="page-content" id="main-content">
          {children}
        </div>
      </main>
    </div>
  )
}
