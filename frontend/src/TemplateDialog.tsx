import { useEffect, useState } from 'react'
import type { NewPage } from './db'
import type { Template } from './templates'
import { Dialog, messageOf } from './ui'

export default function TemplateDialog({ onPick, onClose }: { onPick: (page: NewPage) => void; onClose: () => void }) {
  const [templates, setTemplates] = useState<Template[]>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    import('./templates')
      .then((m) => m.getTemplates())
      .then(setTemplates, (e) => setError(messageOf(e)))
  }, [])

  return (
    <Dialog title="Choose a template" wide onClose={onClose}>
      {error && <p className="error" role="alert">Templates couldn't be loaded. {error}</p>}
      {!templates && !error && <p className="hint">Loading templates…</p>}
      <ul>
        {templates?.map(({ about, page }) => (
          <li key={page.name}>
            <button type="button" className="template" onClick={() => onPick(page)}>
              <span className="cover"><img src={page.thumb} alt="" /></span>
              <strong>{page.name}</strong>
              <small>{about}</small>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
