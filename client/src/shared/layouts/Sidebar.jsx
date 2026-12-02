import {
  BadgeAlert,
  BookOpenText,
  ChartNoAxesCombined,
  HandHeart,
  LayoutDashboard,
  Landmark,
  Users,
  UsersRound,
  UserCheck,
  ScrollText,
  CalendarDays,
  CalendarRange,
  SlidersHorizontal,
  ShieldCheck,
  ClipboardList,
  LogOut,
  Siren,
} from 'lucide-react'
import ProfileAvatar from '../../modules/members/components/ProfileAvatar.jsx'

const navigationGroups = [
  {
    label: 'Overview',
    items: [{ key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    label: 'Finance',
    items: [
      { key: 'welfareContributions', label: 'Welfare', icon: HandHeart },
      { key: 'shares', label: 'Shares', icon: Landmark },
      { key: 'emergencyContributions', label: 'Emergency', icon: Siren },
      { key: 'fines', label: 'Fines and penalties', icon: BadgeAlert },
      { key: 'reports', label: 'Reports', icon: ChartNoAxesCombined },
    ],
  },
  {
    label: 'People',
    items: [
      { key: 'members', label: 'Members', icon: UsersRound },
      { key: 'approvals', label: 'Approvals', icon: UserCheck },
    ],
  },
  {
    label: 'Group',
    items: [
      { key: 'calendar', label: 'Calendar', icon: CalendarRange },
      { key: 'meetings', label: 'Meetings', icon: CalendarDays },
      { key: 'minutes', label: 'Meeting Minutes', icon: BookOpenText },
      { key: 'groupRules', label: 'Group Rules', icon: ScrollText },
    ],
  },
  {
    label: 'Administration',
    items: [
      { key: 'technicalAdmin', label: 'Technical Administration', icon: ShieldCheck },
      { key: 'auditLog', label: 'Audit Log Report', icon: ClipboardList },
      { key: 'settings', label: 'Settings', icon: SlidersHorizontal },
    ],
  },
]

const roleNavigation = {
  member: [
    'dashboard',
    'welfareContributions',
    'shares',
    'emergencyContributions',
    'fines',
    'members',
    'groupRules',
    'calendar',
    'meetings',
    'minutes',
    'settings',
  ],
  treasurer: [
    'dashboard',
    'welfareContributions',
    'shares',
    'emergencyContributions',
    'fines',
    'members',
    'reports',
    'groupRules',
    'calendar',
    'meetings',
    'minutes',
    'settings',
  ],
  chairperson: [
    'dashboard',
    'welfareContributions',
    'shares',
    'emergencyContributions',
    'fines',
    'members',
    'approvals',
    'reports',
    'groupRules',
    'calendar',
    'meetings',
    'minutes',
    'settings',
  ],
  secretary: [
    'dashboard',
    'welfareContributions',
    'shares',
    'emergencyContributions',
    'fines',
    'members',
    'groupRules',
    'calendar',
    'meetings',
    'minutes',
    'settings',
  ],
  technical_admin: [
    'technicalAdmin',
    'auditLog',
    'settings',
  ],
}

export default function Sidebar({
  page,
  onNavigate,
  user,
  role,
  onLogout,
  loggingOut = false,
  onClose,
  mobileOpen = false,
}) {
  const userRole = String(role || user?.role || 'member')
    .toLowerCase()
    .replace(/\s+/g, '')

  const allowedItems =
    roleNavigation[userRole] || roleNavigation.member

  const visibleGroups = navigationGroups
    .map(group => ({
      ...group,
      items: group.items.filter(item => allowedItems.includes(item.key)),
    }))
    .filter(group => group.items.length > 0)
  const displayName = user?.fullName || user?.full_name || user?.name || 'Account'
  const displayRole = String(user?.role || 'member').replace(/([A-Z])/g, ' $1')

  return (
    <aside className={`sidebar${mobileOpen ? ' sidebar-open' : ''}`}>
      <a className="sidebar-brand" href="#main-content" onClick={onClose}>
        <span className="sidebar-brand-icon"><Users size={21} /></span>
        <span className="sidebar-brand-text">
          <strong>Pamoja<span>.</span></strong>
          <small>Umoja Welfare</small>
        </span>
      </a>

      <div className="sidebar-group-label">
        <small>YOUR GROUP</small>
        <p>Umoja Welfare</p>
      </div>

      <nav id="app-navigation" className="sidebar-navigation" aria-label="Main navigation">
        {visibleGroups.map(group => (
          <div className="sidebar-nav-group" key={group.label}>
            <p className="sidebar-section-title">{group.label}</p>
            <ul>
              {group.items.map((item) => {
                const Icon = item.icon
                const active = page === item.key

                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      className={`sidebar-nav-item${active ? ' active' : ''}`}
                      onClick={() => {
                        onNavigate?.(item.key)
                        onClose?.()
                      }}
                      aria-current={active ? 'page' : undefined}
                    >
                      <Icon size={18} strokeWidth={1.8} />
                      <span>{item.label}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-user">
          <ProfileAvatar
            userId={user?.id}
            name={displayName}
            profilePictureUpdatedAt={user?.profilePictureUpdatedAt}
          />
          <span className="sidebar-user-copy">
            <strong>{displayName}</strong>
            <small>{displayRole}</small>
          </span>
        </div>
        <button
          className="sidebar-logout-button"
          type="button"
          onClick={onLogout}
          disabled={loggingOut}
          aria-live="polite"
        >
          <LogOut size={17} strokeWidth={1.8} />
          <span>{loggingOut ? 'Signing out…' : 'Sign out'}</span>
        </button>
      </div>
    </aside>
  )
}
