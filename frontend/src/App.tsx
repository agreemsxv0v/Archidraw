import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Dashboard from './Dashboard'
import type { EditorHandle } from './Editor'
import { blend } from './motion'
import { startSync } from './sync'

// The editor is large, so the project list doesn't wait for it.
const Editor = lazy(() => import('./Editor'))
const Viewer = lazy(() => import('./Viewer'))

export type Theme = 'light' | 'dark'

const readProjectId = () => new URLSearchParams(location.search).get('project')
// After the #, so the link's secret stays out of server logs.
const readShareId = () => /^#share=([\w-]+)$/.exec(location.hash)?.[1]

export default function App() {
  const [projectId, setProjectId] = useState(readProjectId)
  const [shareId, setShareId] = useState(readShareId)
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('archidraw-theme')
    if (saved === 'light' || saved === 'dark') return saved
    return 'dark'
  })

  useEffect(startSync, [])

  const editor = useRef<EditorHandle>(null)
  const leaving = useRef(false)

  useEffect(() => {
    // The address has already changed by now, so put it back if the user decides to stay.
    const onPop = async () => {
      if (leaving.current) return
      leaving.current = true
      const leave = (await editor.current?.canLeave()) ?? true
      leaving.current = false
      if (leave) {
        setProjectId(readProjectId())
        setShareId(readShareId())
      }
      else if (readProjectId() !== projectId) history.pushState(null, '', `?project=${projectId}`)
    }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [projectId])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content = theme === 'dark' ? '#070b14' : '#eef1f6'
    localStorage.setItem('archidraw-theme', theme)
  }, [theme])

  const open = (id: string | null) => {
    history.pushState(null, '', id ? `?project=${id}` : location.pathname)
    blend(() => {
      setProjectId(id)
      setShareId(undefined)
    })
  }
  const toggleTheme = () => blend(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')))

  if (shareId) {
    return (
      <Suspense fallback={<p className="notice">Opening…</p>}>
        <Viewer key={shareId} shareId={shareId} onExit={() => open(null)} onOpen={open} theme={theme} onToggleTheme={toggleTheme} />
      </Suspense>
    )
  }
  if (!projectId) return <Dashboard onOpen={open} theme={theme} onToggleTheme={toggleTheme} />
  return (
    <div className="stage">
      <Suspense fallback={<p className="notice">Opening project…</p>}>
        <Editor key={projectId} ref={editor} projectId={projectId} onExit={() => open(null)} theme={theme} onToggleTheme={toggleTheme} />
      </Suspense>
    </div>
  )
}
