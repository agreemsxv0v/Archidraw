import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Minimize, Play, Square } from 'lucide-react'

// Safari only knew these names before version 16.4.
type OldDocument = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void }
type OldElement = HTMLElement & { webkitRequestFullscreen?: () => void }

const shown = () => document.fullscreenElement ?? (document as OldDocument).webkitFullscreenElement

function leave() {
  if (!shown()) return
  if (document.exitFullscreen) document.exitFullscreen().catch(() => {})
  else (document as OldDocument).webkitExitFullscreen?.()
}

/** Whether the drawing fills the screen. iPhones keep the browser's bars, so there it only hides ours. */
export function useFullScreen() {
  const [full, setFull] = useState(false)

  useEffect(() => {
    // Also when it was closed with Esc.
    const onChange = () => !shown() && setFull(false)
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
      leave()
    }
  }, [])

  const enter = useCallback(() => {
    setFull(true)
    const page = document.documentElement as OldElement
    if (page.requestFullscreen) page.requestFullscreen().catch(() => {})
    else page.webkitRequestFullscreen?.()
  }, [])
  const exit = useCallback(() => {
    setFull(false)
    leave()
  }, [])
  return { full, enter, exit }
}

/** What is left to press while the drawing fills the screen. */
export function FullScreenBar({ page, pages, onPage, playing, onPlay, onExit }: {
  /** Counted from 0. */
  page: number
  pages: number
  onPage: (page: number) => void
  playing: boolean
  onPlay: () => void
  onExit: () => void
}) {
  return (
    <div className="full-bar" role="group" aria-label="Full screen">
      {pages > 1 && (
        <>
          <button type="button" className="icon-button" aria-label="Previous page" title="Previous page" disabled={page <= 0} onClick={() => onPage(page - 1)}>
            <ChevronLeft size={18} />
          </button>
          <span role="status" aria-label={`Page ${page + 1} of ${pages}`}>{page + 1} / {pages}</span>
          <button type="button" className="icon-button" aria-label="Next page" title="Next page" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
            <ChevronRight size={18} />
          </button>
        </>
      )}
      <button type="button" className="icon-button" aria-label={playing ? 'Stop playing' : 'Play'} title={playing ? 'Stop' : 'Play'} onClick={onPlay}>
        {playing ? <Square size={16} /> : <Play size={17} />}
      </button>
      <button type="button" className="icon-button" aria-label="Exit full screen" title="Exit full screen (Esc)" onClick={onExit}>
        <Minimize size={17} />
      </button>
    </div>
  )
}
