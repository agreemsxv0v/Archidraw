import { useCallback, useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { Comment } from './api'
import type { PageMeta } from './db'
import { messageOf } from './ui'

const REFRESH = 30_000
const NAME = 'archidraw-name'
const when = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** What people say about a project. Used by its owner and by visitors with the link. */
export default function CommentsPanel({ pages, pageId, load, send, remove, visitorName, onLoaded, onSelectPage }: {
  pages: PageMeta[]
  pageId: string
  load: () => Promise<Comment[]>
  send: (text: string, name: string) => Promise<Comment>
  /** Only the owner can delete comments. */
  remove?: (id: string) => Promise<unknown>
  /** For visitors, who say their own name. The owner's is known. */
  visitorName?: string
  onLoaded?: (count: number) => void
  onSelectPage: (id: string) => void
}) {
  const [comments, setComments] = useState<Comment[]>()
  const [name, setName] = useState(() => localStorage.getItem(NAME) ?? visitorName ?? '')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const show = useCallback(
    (found: Comment[]) => {
      setComments(found)
      onLoaded?.(found.length)
    },
    [onLoaded],
  )

  useEffect(() => {
    let current = true
    const refresh = () => {
      if (document.visibilityState === 'hidden') return
      load().then(
        (found) => {
          if (!current) return
          show(found)
          setError(undefined)
        },
        (e) => current && setError(messageOf(e)),
      )
    }
    refresh()
    const timer = setInterval(refresh, REFRESH)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [load, show])

  const attempt = async (work: () => Promise<Comment[]>) => {
    setBusy(true)
    setError(undefined)
    try {
      show(await work())
    } catch (e) {
      setError(messageOf(e))
    }
    setBusy(false)
  }

  const add = () =>
    attempt(async () => {
      if (visitorName !== undefined) localStorage.setItem(NAME, name.trim())
      const added = await send(text.trim(), name.trim())
      setText('')
      return [...(comments ?? []).filter((c) => c.id !== added.id), added]
    })

  const pageName = (id: string) => pages.find((p) => p.id === id)?.name

  return (
    <div className="panel-body comments">
      {!comments && !error && <p className="hint" role="status">Loading comments…</p>}
      {comments && !comments.length && <p className="hint">No comments yet.</p>}
      {!!comments?.length && (
        <ol>
          {comments.map((comment) => (
            <li key={comment.id}>
              <div className="comment-head">
                <strong>{comment.name}</strong>
                {comment.by_owner && <span className="badge">Owner</span>}
                {remove && (
                  <button
                    type="button"
                    className="icon-button small"
                    aria-label={`Delete comment by ${comment.name}`}
                    title="Delete"
                    disabled={busy}
                    onClick={() =>
                      confirm('Delete this comment? This can\'t be undone.') &&
                      void attempt(async () => {
                        await remove(comment.id)
                        return comments.filter((c) => c.id !== comment.id)
                      })
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
              <p>{comment.text}</p>
              <small>
                {when.format(new Date(comment.created_at))}
                {pages.length > 1 && pageName(comment.page_id) && (
                  <>
                    {' · '}
                    <button type="button" className="link" onClick={() => onSelectPage(comment.page_id)}>{pageName(comment.page_id)}</button>
                  </>
                )}
              </small>
            </li>
          ))}
        </ol>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        {visitorName !== undefined && (
          <label>
            Your name
            <input value={name} maxLength={60} required autoComplete="name" onChange={(e) => setName(e.target.value)} />
          </label>
        )}
        <label>
          {pages.length > 1 ? `Comment on "${pageName(pageId)}"` : 'Comment'}
          <textarea value={text} maxLength={1000} required rows={3} onChange={(e) => setText(e.target.value)} />
        </label>
        <button type="submit" className="button primary" disabled={busy || !text.trim() || (visitorName !== undefined && !name.trim())}>
          {busy ? 'Sending…' : 'Send'}
        </button>
      </form>
    </div>
  )
}
