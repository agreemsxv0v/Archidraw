import { useEffect, useState } from 'react'
import type { NewPage } from './db'
import Thumb from './Thumb'
import { Dialog, messageOf } from './ui'

const EXAMPLE = `Mobile app -> API gateway
Web app -> API gateway
API gateway -> Login service
API gateway -> Orders service
Orders service -> Orders database: saves
Orders service ..> Email`

const DRAFT = 'archidraw-text'

/** Turns lines like "A -> B" into boxes and arrows. */
export default function TextDialog({ action, onDone, onClose }: { action: string; onDone: (page: NewPage) => void; onClose: () => void }) {
  // Kept while the tab is open, so the text can be changed and drawn again.
  const [text, setText] = useState(() => sessionStorage.getItem(DRAFT) ?? EXAMPLE)
  // Until chosen, as the text says, or left to right.
  const [wanted, setWanted] = useState<boolean>()
  const [drawn, setDrawn] = useState<{ text: string; wanted?: boolean; down: boolean; page: NewPage; preview?: string }>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    let current = true
    sessionStorage.setItem(DRAFT, text)
    const timer = setTimeout(async () => {
      try {
        const { drawText } = await import('./diagram')
        const result = await drawText(text, wanted)
        if (!current) return
        setDrawn(result && { text, wanted, ...result })
        setError(undefined)
      } catch (e) {
        if (current) setError(messageOf(e))
      }
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [text, wanted])

  const ready = !error && drawn?.text === text && drawn.wanted === wanted

  return (
    <Dialog title="Create from text" roomy onClose={onClose}>
      <p className="text-help">
        Write one connection on each line, like <code>App -&gt; Database</code>. Add words to an arrow with <code>App -&gt; Database: saves</code>, use <code>..&gt;</code> for a
        dashed arrow, or choose an icon with <code>Shop [Server]</code>. Mermaid flowcharts work too.
      </p>
      <div className="text-diagram">
        <label>
          Your diagram
          <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoCapitalize="sentences" />
        </label>
        <div className="preview" aria-live="polite">
          {drawn?.preview ? <Thumb src={drawn.preview} alt="Preview of the diagram" /> : 'The preview appears here.'}
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => setWanted(!(wanted ?? drawn?.down))}>
          {(wanted ?? drawn?.down) ? 'Arrange left to right' : 'Arrange top to bottom'}
        </button>
        <button type="button" className="button primary" disabled={!ready} onClick={() => drawn && onDone(drawn.page)}>
          {action}
        </button>
      </div>
    </Dialog>
  )
}
