import {
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  HandCoins,
  HeartHandshake,
  Landmark,
  UsersRound,
} from 'lucide-react'
import '../styles/landing.css'

const features = [
  {
    icon: HandCoins,
    category: 'CONTRIBUTIONS',
    title: 'Know where the money goes.',
    text: 'Record welfare contributions, keep payment details together, and follow the group fund.',
    tone: 'lime',
  },
  {
    icon: HeartHandshake,
    category: 'WELFARE SUPPORT',
    title: 'Support members with care.',
    text: 'Review welfare requests with a clear member, amount, purpose, and decision trail.',
    tone: 'coral',
  },
  {
    icon: UsersRound,
    category: 'MEMBERSHIP',
    title: 'Keep everyone connected.',
    text: 'Manage member access and make group information easy for members to find.',
    tone: 'blue',
  },
  {
    icon: CalendarDays,
    category: 'MEETINGS',
    title: 'Bring plans to life.',
    text: 'Keep meeting details, shared minutes, and group decisions in one place.',
    tone: 'violet',
  },
]

function Brand() {
  return (
    <div className="landing-brand" aria-label="Pamoja home">
      <span className="landing-brand-icon"><UsersRound size={20} /></span>
      <span>Pamoja<span>.</span></span>
    </div>
  )
}

function WorkspacePreview() {
  return (
    <section className="landing-workspace" aria-label="Preview of the Pamoja workspace">
      <div className="landing-workspace-top">
        <div className="landing-workspace-brand">
          <span className="landing-workspace-mark"><UsersRound size={16} /></span>
          <span><strong>Pamoja</strong><small>GROUP WORKSPACE</small></span>
        </div>
        <span className="landing-workspace-status"><i /> Together, at a glance</span>
      </div>

      <div className="landing-workspace-intro">
        <span>YOUR GROUP, WELL ORGANISED</span>
        <h2>Everything important,<br />all in one place.</h2>
        <p>Less searching. Clearer decisions. A better view for everyone.</p>
      </div>

      <div className="landing-workspace-grid">
        <article className="landing-workspace-tile landing-workspace-tile--funds">
          <span className="landing-workspace-tile-icon"><Landmark size={18} /></span>
          <span><strong>Group funds</strong><small>Contributions &amp; welfare</small></span>
          <ArrowRight size={16} aria-hidden="true" />
        </article>
        <article className="landing-workspace-tile landing-workspace-tile--people">
          <span className="landing-workspace-tile-icon"><UsersRound size={18} /></span>
          <span><strong>People</strong><small>Members &amp; approvals</small></span>
          <ArrowRight size={16} aria-hidden="true" />
        </article>
        <article className="landing-workspace-tile landing-workspace-tile--meetings">
          <span className="landing-workspace-tile-icon"><CalendarDays size={18} /></span>
          <span><strong>Meetings</strong><small>Plans &amp; minutes</small></span>
          <ArrowRight size={16} aria-hidden="true" />
        </article>
        <article className="landing-workspace-tile landing-workspace-tile--reports">
          <span className="landing-workspace-tile-icon"><ChartNoAxesCombined size={18} /></span>
          <span><strong>Reports</strong><small>Activity &amp; oversight</small></span>
          <ArrowRight size={16} aria-hidden="true" />
        </article>
      </div>

      <div className="landing-workspace-foot">
        <span className="landing-workspace-check"><Check size={14} /></span>
        <span><strong>Built for shared responsibility</strong><small>The right details, visible to the right people.</small></span>
        <BadgeCheck size={20} aria-hidden="true" />
      </div>
    </section>
  )
}

export default function LandingPage({ onLogin, onRegister }) {
  const go = (event, action) => {
    event.preventDefault()
    action?.()
  }

  return (
    <main className="landing-page" id="top">
      <header className="landing-header">
        <Brand />
        <div className="landing-header-actions">
          <button className="landing-login" type="button" onClick={onLogin}>Sign in</button>
          <button className="landing-signup" type="button" onClick={onRegister}>
            Join your group <ArrowRight size={16} />
          </button>
        </div>
      </header>

      <section className="landing-hero">
        <div className="landing-hero-copy">
          <span className="landing-eyebrow"><i /> GROUP LIFE, MADE CLEARER</span>
          <h1>When we move<br />together, we move<br /><em>forward.</em></h1>
          <p>
            Pamoja brings your group’s welfare, people, and plans into one
            welcoming space—so every member can stay informed and every
            decision has a home.
          </p>
          <div className="landing-hero-actions">
            <a className="landing-primary" href="#join" onClick={event => go(event, onRegister)}>
              Get started <ArrowRight size={17} />
            </a>
            <a className="landing-secondary" href="#features">
              Explore Pamoja <ArrowDown size={16} />
            </a>
          </div>
          <div className="landing-hero-points">
            <span><Check size={14} /> Clear group records</span>
            <span><Check size={14} /> Shared decisions</span>
          </div>
        </div>
        <WorkspacePreview />
        <div className="landing-hero-orbit landing-hero-orbit--one" aria-hidden="true" />
        <div className="landing-hero-orbit landing-hero-orbit--two" aria-hidden="true" />
      </section>

      <section className="landing-trust-strip" aria-label="Pamoja highlights">
        <span>ONE SHARED SPACE</span><i />
        <span>MONEY WITH A CLEAR STORY</span><i />
        <span>PEOPLE AT THE CENTRE</span><i />
        <span>PLANS THAT STAY VISIBLE</span>
      </section>

      <section className="landing-feature-section" id="features">
        <div className="landing-section-heading">
          <div>
            <span className="landing-eyebrow">MORE THAN A RECORD BOOK</span>
            <h2>Make room for the work<br />that <em>brings you together.</em></h2>
          </div>
          <p>
            From routine contributions to important group decisions, give
            everyday work a clearer rhythm.
          </p>
        </div>
        <div className="landing-feature-grid">
          {features.map(({ icon: Icon, category, title, text, tone }, index) => (
            <article className={`landing-feature landing-feature--${tone}`} key={category}>
              <span className="landing-feature-number">0{index + 1}</span>
              <span className="landing-feature-icon"><Icon size={22} strokeWidth={1.8} /></span>
              <span className="landing-feature-category">{category}</span>
              <h3>{title}</h3>
              <p>{text}</p>
              <span className="landing-feature-arrow" aria-hidden="true"><ArrowRight size={17} /></span>
            </article>
          ))}
        </div>
      </section>

      <section className="landing-steps" id="how-it-works">
        <div className="landing-steps-intro">
          <span className="landing-eyebrow">A GOOD PLACE TO BEGIN</span>
          <h2>Your group.<br />Your pace.<br /><em>One next step.</em></h2>
          <p>Join your group and get a clear view of the information and tools available to you.</p>
          <button type="button" onClick={onRegister}>Create an account <ArrowRight size={16} /></button>
        </div>
        <ol>
          <li><span>01</span><div><h3>Request to join</h3><p>Create your account with your details and send a membership request.</p></div><Check size={17} /></li>
          <li><span>02</span><div><h3>Get approved</h3><p>Your group’s chairperson reviews your request and confirms access.</p></div><Check size={17} /></li>
          <li><span>03</span><div><h3>Take part</h3><p>Follow group activity, view shared records, and stay up to date.</p></div><Check size={17} /></li>
        </ol>
      </section>

      <section className="landing-cta" id="join">
        <span className="landing-cta-art" aria-hidden="true"><UsersRound size={29} /></span>
        <div>
          <span>TOGETHER IS A GOOD PLACE TO START</span>
          <h2>Bring your group into focus.</h2>
          <p>Join your community and find your place in the conversation.</p>
        </div>
        <button type="button" onClick={onRegister}>Join your group <ArrowRight size={17} /></button>
      </section>

      <footer className="landing-footer">
        <Brand />
        <span>Good things grow when they’re shared.</span>
        <button type="button" onClick={onLogin}>Member sign in</button>
        <small>© {new Date().getFullYear()} Pamoja</small>
      </footer>
    </main>
  )
}
