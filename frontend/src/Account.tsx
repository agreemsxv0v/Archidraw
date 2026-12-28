import { useEffect, useRef, useState } from 'react'
import { Cloud, CloudOff, UserRound, X } from 'lucide-react'
import { login, logout, requestSync, signup, useSync, type SyncState } from './sync'
import { Menu, messageOf } from './ui'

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
    <Menu
      label={`Account: ${user.email}`}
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
      ]}
    >
      {phase === 'offline' ? <CloudOff size={16} /> : <Cloud size={16} />} <span role="status">{LABELS[phase]}</span>
    </Menu>
  )
}

/** Shown in the editor, beside whether the page is saved in this browser. */
export function SyncStatus({ projectId }: { projectId: string }) {
  const { user, phase, message, waiting } = useSync()
  if (!user) return null
  const text = waiting.includes(projectId) ? 'Changed on another device. Go back to projects to combine.' : LABELS[phase]
  return <span className="sync-status" role="status" title={message ?? text}>{text}</span>
}

function AccountDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(undefined)
    try {
      await (creating ? signup : login)(String(form.get('email')), String(form.get('password')))
      onClose()
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="template-dialog account-dialog"
      aria-labelledby="account-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="dialog-body">
        <header>
          <h2 id="account-title">{creating ? 'Create an account' : 'Log in'}</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </header>
        <p className="hint">Projects in this browser will be saved to your account, so you can open them on any device.</p>
        <form onSubmit={submit}>
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required autoFocus />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete={creating ? 'new-password' : 'current-password'}
              minLength={creating ? 10 : undefined}
              maxLength={200}
              required
            />
            {creating && <small className="hint">At least 10 characters. It can't be reset yet, so keep it somewhere safe.</small>}
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? 'Connecting…' : creating ? 'Create account' : 'Log in'}
          </button>
          {busy && <p className="hint">This can take a minute if the server was asleep.</p>}
        </form>
        <button type="button" className="link" disabled={busy} onClick={() => { setCreating(!creating); setError(undefined) }}>
          {creating ? 'I already have an account' : 'Create an account'}
        </button>
      </div>
    </dialog>
  )
}
