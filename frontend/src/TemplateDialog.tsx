import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { NewPage } from './db'
import type { Template } from './templates'
import { messageOf } from './ui'

export default function TemplateDialog({ onPick, onClose }: { onPick: (page: NewPage) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [templates, setTemplates] = useState<Template[]>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    import('./templates')
      .then((m) => m.getTemplates())
      .then(setTemplates, (e) => setError(messageOf(e)))
    return () => element.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="template-dialog"
      aria-labelledby="template-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      <div className="dialog-body">
        <header>
          <h2 id="template-title">Choose a template</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </header>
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
      </div>
    </dialog>
  )
}
