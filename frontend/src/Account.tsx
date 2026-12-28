import { useEffect, useState } from 'react'
import { Cloud, CloudOff, UserRound } from 'lucide-react'
import { api } from './api'
import { deleteAccount, login, logout, requestSync, resetPassword, sendConfirmation, signup, useSync, type SyncState } from './sync'
import { Dialog, Menu, messageOf, NameInput } from './ui'

const LABELS: Record<SyncState['phase'], string> = {
  idle: 'Synced',
  syncing: 'Syncing…',
  offline: 'Offline',
  error: 'Not fully synced',
}

/** Log in, or see who is logged in. */
export default function AccountButton() {
  const { user, phase, message } = useSync()
  const [asking, setAsking] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string>()

  if (!user) {
    return (
      <>
        <button type="button" className="button" onClick={() => setAsking(true)} title={message}>
          <UserRound size={16} /> Log in
        </button>
        {asking && <AccountDialog onClose={() => setAsking(false)} />}
      </>
    )
  }
  return (
    <>
      <Menu
        label={`Account: ${user.name || user.email}`}
        className="button"
        items={[
          { label: 'Sync now', hint: error ?? user.email, run: () => requestSync() },
          {
            label: 'Log out',
            hint: 'Projects stay in this browser',
            run: () => {
              setError(undefined)
              logout().catch((e) => setError(messageOf(e)))
            },
          },
          { label: 'Delete account', danger: true, run: () => setDeleting(true) },
        ]}
      >
        {phase === 'offline' ? <CloudOff size={16} /> : <Cloud size={16} />} <span role="status">{LABELS[phase]}</span>
      </Menu>
      {deleting && <DeleteDialog email={user.email} onClose={() => setDeleting(false)} />}
    </>
  )
}

/** Shown in the editor, beside whether the page is saved in this browser. */
export function SyncStatus({ projectId }: { projectId: string }) {
  const { user, phase, message, waiting } = useSync()
  if (!user) return null
  const text = waiting.includes(projectId) ? 'Changed on another device. Go back to projects to combine.' : LABELS[phase]
  return (
    <span className="sync-status" role="status" title={message ?? text}>
      {text}
    </span>
  )
}

/** Handles links from our emails, and asks for the email address to be confirmed. */
export function EmailNotices() {
  const { user } = useSync()
  const [resetToken, setResetToken] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // The secret is after the #, so it never reaches server logs. Taken out of the address at once.
    const openLink = () => {
      const [, purpose, token] = /^#(reset|confirm)=([\w-]+)$/.exec(location.hash) ?? []
      if (!token) return
      history.replaceState(null, '', location.pathname + location.search)
      if (purpose === 'reset') setResetToken(token)
      else {
        setNotice('Confirming your email…')
        api.confirm(token).then(
          () => {
            setNotice('Your email is confirmed.')
            requestSync()
          },
          (e) => setNotice(messageOf(e)),
        )
      }
    }
    openLink()
    addEventListener('hashchange', openLink)
    return () => removeEventListener('hashchange', openLink)
  }, [])

  const send = async (email?: string) => {
    setBusy(true)
    try {
      await sendConfirmation(email)
      setNotice('Email sent. It can take a few minutes, and may be in your spam folder.')
    } catch (e) {
      setNotice(messageOf(e))
    }
    setBusy(false)
  }

  return (
    <>
      {resetToken && <AccountDialog resetToken={resetToken} onClose={() => setResetToken(undefined)} />}
      {user?.confirm_email && (
        <div className="info">
          <span>Please confirm your email with the link we sent to</span>
          {editing ? (
            <NameInput
              value={user.email}
              label="Email"
              onDone={(email) => {
                setEditing(false)
                if (email) void send(email)
              }}
            />
          ) : (
            <strong>{user.email}</strong>
          )}
          <button type="button" className="link" disabled={busy} onClick={() => void send()}>
            Send again
          </button>
          <button type="button" className="link" disabled={busy} onClick={() => setEditing(true)}>
            Change email
          </button>
        </div>
      )}
      {notice && (
        <div className="info" role="status">
          <span>{notice}</span>
          <button type="button" className="link" onClick={() => setNotice(undefined)}>
            Dismiss
          </button>
        </div>
      )}
    </>
  )
}

function DeleteDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    setBusy(true)
    setError(undefined)
    try {
      await deleteAccount(password)
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }

  return (
    <Dialog title="Delete account" onClose={onClose}>
      <p>
        This deletes the account <strong>{email}</strong> for good, with its projects, images and shared links. Projects in this browser stay here.
      </p>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="delete-password">Password</label>
          <input id="delete-password" name="password" type="password" autoComplete="current-password" maxLength={200} required />
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button delete" disabled={busy}>
          {busy ? 'Deleting…' : 'Delete my account'}
        </button>
      </form>
    </Dialog>
  )
}

type Mode = 'login' | 'signup' | 'forgot' | 'reset'

const TEXT: Record<Mode, { title: string; hint: string; submit: string }> = {
  login: { title: 'Log in', hint: 'Projects in this browser will be saved to your account, so you can open them on any device.', submit: 'Log in' },
  signup: {
    title: 'Create an account',
    hint: 'Projects in this browser will be saved to your account, so you can open them on any device.',
    submit: 'Create account',
  },
  forgot: {
    title: 'Reset your password',
    hint: "Enter your account's email and we'll send you a link to choose a new password.",
    submit: 'Send link',
  },
  reset: { title: 'Choose a new password', hint: 'You will be logged out on your other devices.', submit: 'Save and log in' },
}

function AccountDialog({ onClose, resetToken }: { onClose: () => void; resetToken?: string }) {
  const [mode, setMode] = useState<Mode>(resetToken ? 'reset' : 'login')
  const [sentTo, setSentTo] = useState<string>()
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const [name, email, password] = ['name', 'email', 'password'].map((field) => String(form.get(field) ?? ''))
    setBusy(true)
    setError(undefined)
    try {
      if (mode === 'forgot') {
        await api.forgot(email)
        setSentTo(email)
        setBusy(false)
        return
      }
      if (mode === 'signup') await signup(name, email, password)
      else if (mode === 'reset') await resetPassword(resetToken!, password)
      else await login(email, password)
      onClose()
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }

  const change = (next: Mode) => {
    setMode(next)
    setError(undefined)
    setSentTo(undefined)
  }
  const choosing = mode === 'signup' || mode === 'reset'

  return (
    <Dialog title={TEXT[mode].title} onClose={onClose}>
      {sentTo ? (
        <p role="status">
          If there is an account for <strong>{sentTo}</strong>, a link is on its way. It works for 30 minutes. If it doesn't arrive, check your spam
          folder.
        </p>
      ) : (
        <>
          <p className="hint">{TEXT[mode].hint}</p>
          <form onSubmit={submit}>
            {mode === 'signup' && (
              <div className="field">
                <label htmlFor="account-name">Name</label>
                <input id="account-name" name="name" autoComplete="name" maxLength={120} required autoFocus />
              </div>
            )}
            {mode !== 'reset' && (
              <div className="field">
                <label htmlFor="account-email">Email</label>
                <input id="account-email" name="email" type="email" autoComplete="email" required autoFocus />
              </div>
            )}
            {mode !== 'forgot' && (
              <div className="field">
                <label htmlFor="account-password">Password</label>
                <span className="password">
                  <input
                    id="account-password"
                    name="password"
                    type={shown ? 'text' : 'password'}
                    aria-describedby={choosing ? 'account-password-hint' : undefined}
                    autoComplete={choosing ? 'new-password' : 'current-password'}
                    minLength={choosing ? 10 : undefined}
                    maxLength={200}
                    required
                  />
                  <button type="button" aria-label="Show password" aria-pressed={shown} onClick={() => setShown(!shown)}>
                    {shown ? 'Hide' : 'Show'}
                  </button>
                </span>
                {choosing && (
                  <small id="account-password-hint" className="hint">
                    At least 10 characters.
                  </small>
                )}
              </div>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? 'Connecting…' : TEXT[mode].submit}
            </button>
            {busy && <p className="hint">This can take a minute if the server was asleep.</p>}
          </form>
        </>
      )}
      {mode === 'login' && (
        <button type="button" className="link" disabled={busy} onClick={() => change('forgot')}>
          Forgot password?
        </button>
      )}
      {mode === 'login' && (
        <button type="button" className="link" disabled={busy} onClick={() => change('signup')}>
          Create an account
        </button>
      )}
      {mode === 'signup' && (
        <button type="button" className="link" disabled={busy} onClick={() => change('login')}>
          I already have an account
        </button>
      )}
      {mode === 'forgot' && (
        <button type="button" className="link" disabled={busy} onClick={() => change('login')}>
          Back to log in
        </button>
      )}
      {mode === 'reset' && error && (
        <button type="button" className="link" disabled={busy} onClick={() => change('forgot')}>
          Send a new link
        </button>
      )}
    </Dialog>
  )
}
