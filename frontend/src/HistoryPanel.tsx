import { useEffect, useState } from 'react'
import { listVersions, localChanges, type Project, type Version } from './db'
import Thumb from './Thumb'
import { messageOf } from './ui'

const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })
const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

function when(at: number) {
  const today = new Date().setHours(0, 0, 0, 0)
  if (at >= today) return `Today, ${time.format(at)}`
  if (at >= new Date(today).setDate(new Date(today).getDate() - 1)) return `Yesterday, ${time.format(at)}`
  return `${date.format(at)}, ${time.format(at)}`
}

/** Earlier versions of the open page, and pages that were deleted. */
export default function HistoryPanel({ project, pageId, onRestore }: { project: Project; pageId: string; onRestore: (version: Version) => void }) {
  const [versions, setVersions] = useState<Version[]>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    let current = true
    const load = () =>
      listVersions(project.id).then(
        (found) => current && setVersions(found),
        (e) => current && setError(messageOf(e)),
      )
    void load()
    localChanges.addEventListener('change', load)
    return () => {
      current = false
      localChanges.removeEventListener('change', load)
    }
  }, [project.id])

  const here = versions?.filter((v) => v.pageId === pageId) ?? []
  // Only the last version of each: it is how the page was when it was deleted.
  const gone = versions?.filter((v) => !project.pages.some((p) => p.id === v.pageId)) ?? []
  const deleted = gone.filter((v, i) => gone.findIndex((other) => other.pageId === v.pageId) === i)

  const list = (items: Version[], label: (version: Version) => string) => (
    <ol className="pages">
      {items.map((version) => (
        <li key={`${version.pageId} ${version.at}`}>
          <button type="button" className="cover" aria-label={`Restore ${label(version)}`} title="Restore this version" onClick={() => onRestore(version)}>
            {version.thumb ? <Thumb src={version.thumb} /> : <span>No preview</span>}
          </button>
          <div className="caption">
            <span>{label(version)}</span>
            <button type="button" className="link" tabIndex={-1} aria-hidden="true" onClick={() => onRestore(version)}>
              Restore
            </button>
          </div>
        </li>
      ))}
    </ol>
  )

  return (
    <div className="panel-body">
      <p className="hint">
        Earlier versions of this page are kept in this browser for 30 days. Restoring one keeps the current drawing here too, so you can go back.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <section>
        <h3>This page</h3>
        {versions && !here.length && <p className="hint">Nothing yet. Versions appear here as you draw.</p>}
        {list(here, (v) => when(v.at))}
      </section>
      {deleted.length > 0 && (
        <section>
          <h3>Deleted pages</h3>
          {list(deleted, (v) => v.name)}
        </section>
      )}
    </div>
  )
}
