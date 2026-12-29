import { useEffect, useState } from 'react'
import { api } from './api'
import { onceInCloud, requestSync, useSync } from './sync'
import { Dialog, messageOf } from './ui'

const linkTo = (shareId: string) => `${location.origin}/#share=${shareId}`

/** Makes a link that lets anyone look at a project, or stops it from working. */
export default function ShareDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { user } = useSync()
  // Undefined until the server has answered.
  const [shareId, setShareId] = useState<string | null>()
  const [comments, setComments] = useState(true)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string>()

  const loggedIn = !!user
  useEffect(() => {
    if (!loggedIn) return
    let current = true
    onceInCloud(() => api.getShare(projectId)).then(
      (share) => {
        if (!current) return
        setShareId(share.share_id)
        if (share.share_id) setComments(!!share.comments)
      },
      (e) => current && setError(messageOf(e)),
    )
    return () => {
      current = false
    }
  }, [projectId, loggedIn])

  const change = async (work: () => Promise<string | null>) => {
    setBusy(true)
    setError(undefined)
    try {
      setShareId(await work())
      setCopied(false)
    } catch (e) {
      setError(messageOf(e))
    }
    setBusy(false)
  }

  const create = () =>
    change(async () => {
      const { share_id } = await onceInCloud(() => api.share(projectId, comments))
      requestSync()
      return share_id
    })

  const allowComments = (allow: boolean) => {
    setComments(allow)
    if (!shareId) return
    void change(() =>
      api.share(projectId, allow).then(
        (share) => share.share_id,
        (e) => {
          setComments(!allow)
          throw e
        },
      ),
    )
  }

  const stop = () => {
    if (!confirm('Stop sharing? The link will stop working for everyone who has it.')) return
    void change(() => api.unshare(projectId).then(() => null))
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(linkTo(shareId!))
      setCopied(true)
    } catch {
      setError("The link couldn't be copied. Select it and copy it yourself.")
    }
  }

  const commentsChoice = (
    <label className="choice">
      <input type="checkbox" checked={comments} disabled={busy} onChange={(e) => allowComments(e.target.checked)} />
      Let people with the link comment
    </label>
  )

  return (
    <Dialog title="Share" onClose={onClose}>
      {!user && <p>Log in from the home page first. Shared projects are shown from your account.</p>}
      {user && shareId === undefined && !error && (
        <p className="hint" role="status">
          Connecting… This can take a minute if the server was asleep.
        </p>
      )}
      {shareId === null && (
        <>
          <p>Anyone with the link can see every page of this project, without an account. They can't change it, but they can save a copy.</p>
          {commentsChoice}
          <button type="button" className="button primary" disabled={busy} onClick={create}>
            {busy ? 'Creating…' : 'Create link'}
          </button>
        </>
      )}
      {shareId && (
        <>
          <p>Anyone with this link can look at this project. Your changes appear there after they sync, when the page is opened again.</p>
          <input readOnly aria-label="Link" value={linkTo(shareId)} onFocus={(e) => e.target.select()} />
          {commentsChoice}
          <button type="button" className="button primary" aria-live="polite" onClick={copy}>
            {copied ? 'Copied' : 'Copy link'}
          </button>
          <button type="button" className="link" disabled={busy} onClick={stop}>
            Stop sharing
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  )
}
