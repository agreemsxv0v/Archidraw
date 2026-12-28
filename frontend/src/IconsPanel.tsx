import { useEffect, useState } from 'react'
import { Frame, Search, Trash2, Upload } from 'lucide-react'
import { changeCustomIcons, listCustomIcons, type CustomIcon } from './db'
import Glyph from './Glyph'
import { COMPONENTS, type Component } from './icons'
import { readIcon, svgDataUrl, type IconChoice } from './scene'
import { messageOf, NameInput, pickFiles } from './ui'

export const ICON_DRAG_TYPE = 'application/x-archidraw-icon'

const CUSTOM_COLOR = '#46536b'

/** Reads a built-in icon back from the button that shows it. */
function builtInChoice(button: HTMLElement, { label, color }: Component): IconChoice {
  const svg = button.querySelector('svg')!.cloneNode(true) as SVGElement
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  svg.setAttribute('width', '96')
  svg.setAttribute('height', '96')
  return {
    label,
    color,
    image: { dataURL: svgDataUrl(new XMLSerializer().serializeToString(svg)), mimeType: 'image/svg+xml', width: 96, height: 96 },
  }
}

export default function IconsPanel({ onInsert, onDrawFrame }: {
  onInsert: (choice: IconChoice) => void
  onDrawFrame: () => void
}) {
  const [query, setQuery] = useState('')
  const [custom, setCustom] = useState<CustomIcon[]>([])
  const [managing, setManaging] = useState(false)
  const [renaming, setRenaming] = useState<string>()
  const [error, setError] = useState<string>()
  const needle = query.trim().toLowerCase()

  useEffect(() => {
    listCustomIcons().then(setCustom, (e) => setError(messageOf(e)))
  }, [])

  const change = async (edit: (icons: CustomIcon[]) => CustomIcon[]) => {
    try {
      setCustom(await changeCustomIcons(edit))
    } catch (e) {
      setError(messageOf(e))
    }
  }

  const upload = async () => {
    setError(undefined)
    const files = await pickFiles('image/svg+xml,image/png,image/jpeg,image/webp', true)
    const results = await Promise.allSettled(files.map(readIcon))
    const added = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
    if (added.length) await change((icons) => [...icons, ...added])
    const failed = results.flatMap((r) => (r.status === 'rejected' ? [messageOf(r.reason)] : []))
    if (failed.length) setError(failed.join(' '))
  }

  const groups = COMPONENTS.map(({ title, items }) => ({
    title,
    items: items.filter((item) => `${item.label} ${title}`.toLowerCase().includes(needle)),
  })).filter((g) => g.items.length)
  const mine = custom.filter((icon) => `${icon.label} your icons`.toLowerCase().includes(needle))

  const tile = (key: string, label: string, picture: React.ReactNode, choose: (button: HTMLElement) => IconChoice) => (
    <button
      key={key}
      type="button"
      draggable
      title={`Add ${label}`}
      onClick={(e) => onInsert(choose(e.currentTarget))}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'copy'
        e.dataTransfer.setData(ICON_DRAG_TYPE, JSON.stringify(choose(e.currentTarget)))
      }}
    >
      <span className="chip">{picture}</span>
      {label}
    </button>
  )

  return (
    <div className="panel-body">
      <label className="search">
        <Search size={15} aria-hidden="true" />
        <input type="search" placeholder="Search icons" aria-label="Search icons" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <button type="button" className="button wide" onClick={onDrawFrame} title="Drag on the page to draw a frame. Things inside it move with it.">
        <Frame size={16} /> Draw a group frame
      </button>

      {(!needle || mine.length > 0) && (
        <section>
          <div className="section-head">
            <h3>Your icons</h3>
            {custom.length > 0 && (
              <button type="button" className="link" onClick={() => setManaging(!managing)}>{managing ? 'Done' : 'Edit'}</button>
            )}
          </div>
          {managing ? (
            <ul className="icon-list">
              {mine.map((icon) => (
                <li key={icon.id}>
                  <span className="chip"><img src={icon.image.dataURL} alt="" /></span>
                  {renaming === icon.id ? (
                    <NameInput
                      value={icon.label}
                      label="Icon name"
                      onDone={(label) => {
                        setRenaming(undefined)
                        if (label) void change((icons) => icons.map((x) => (x.id === icon.id ? { ...x, label } : x)))
                      }}
                    />
                  ) : (
                    <button type="button" className="link name" title="Rename" onClick={() => setRenaming(icon.id)}>{icon.label}</button>
                  )}
                  <button
                    type="button"
                    className="icon-button small"
                    aria-label={`Delete ${icon.label}`}
                    title="Delete. Drawings that use it keep their copy."
                    onClick={() => void change((icons) => icons.filter((x) => x.id !== icon.id))}
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="icon-grid">
              {mine.map((icon) =>
                tile(icon.id, icon.label, <img src={icon.image.dataURL} alt="" draggable={false} />, () => ({
                  label: icon.label, color: CUSTOM_COLOR, image: icon.image,
                })),
              )}
            </div>
          )}
          <button type="button" className="button wide" onClick={upload}>
            <Upload size={16} /> Upload icons
          </button>
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      )}

      {groups.map(({ title, items }) => (
        <section key={title}>
          <h3>{title}</h3>
          <div className="icon-grid">
            {items.map((item) => tile(item.label, item.label, <Glyph icon={item.icon} color={item.color} />, (button) => builtInChoice(button, item)))}
          </div>
        </section>
      ))}
      {!groups.length && !mine.length && <p className="hint">No icons match "{query.trim()}".</p>}
    </div>
  )
}
