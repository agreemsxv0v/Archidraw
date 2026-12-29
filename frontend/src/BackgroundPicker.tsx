import { useState } from 'react'
import { Pipette } from 'lucide-react'
import { CaptureUpdateAction } from '@excalidraw/excalidraw'
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'

// Strong enough to tell apart in the dark theme too, where they turn into dark shades.
const COLORS = { White: '#ffffff', Grey: '#dfe5ee', Blue: '#d3e4ff', Green: '#d3f3df', Yellow: '#fff0b8', Pink: '#ffdbe2' }

/** The page's background, in the canvas menu. Excalidraw's own choices all look black in the dark theme. */
export default function BackgroundPicker({ api }: { api: ExcalidrawImperativeAPI }) {
  const [color, setColor] = useState(() => api.getAppState().viewBackgroundColor.toLowerCase())
  const pick = (next: string) => {
    setColor(next)
    api.updateScene({ appState: { viewBackgroundColor: next }, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
  }
  const other = !Object.values(COLORS).includes(color)
  return (
    <div className="backgrounds" role="group" aria-label="Page background">
      <span>Page background</span>
      <div>
        {Object.entries(COLORS).map(([name, value]) => (
          <button key={value} type="button" title={name} aria-label={name} aria-pressed={value === color} onClick={() => pick(value)}>
            <i style={{ background: value }} />
          </button>
        ))}
        <label title="Another colour" data-chosen={other || undefined}>
          {other ? <i style={{ background: color }} /> : <Pipette size={15} />}
          <input type="color" aria-label="Another colour" value={/^#[0-9a-f]{6}$/.test(color) ? color : '#ffffff'} onChange={(e) => pick(e.target.value)} />
        </label>
      </div>
    </div>
  )
}
