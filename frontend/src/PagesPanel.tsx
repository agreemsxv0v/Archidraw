import { useState, type CSSProperties } from 'react'
import { LayoutTemplate, MoreHorizontal, Plus, TextCursorInput } from 'lucide-react'
import type { PageMeta } from './db'
import { light } from './motion'
import Thumb from './Thumb'
import { Menu, NameInput } from './ui'

export default function PagesPanel({ pages, activeId, thumbs, onSelect, onAdd, onAddTemplate, onText, onRename, onDuplicate, onMove, onDelete }: {
  pages: PageMeta[]
  activeId: string
  thumbs: Record<string, string | undefined>
  onSelect: (id: string) => void
  onAdd: () => void
  onAddTemplate: () => void
  onText: () => void
  onRename: (id: string, name: string) => void
  onDuplicate: (id: string) => void
  onMove: (id: string, to: number) => void
  onDelete: (id: string) => void
}) {
  const [renaming, setRenaming] = useState<string>()
  const [dragging, setDragging] = useState<string>()
  const [over, setOver] = useState<string>()

  return (
    <div className="panel-body">
      <button type="button" className="button wide" onClick={onAdd}>
        <Plus size={16} /> Add page
      </button>
      <button type="button" className="button wide" onClick={onAddTemplate}>
        <LayoutTemplate size={16} /> Add from template
      </button>
      <button type="button" className="button wide" onClick={onText}>
        <TextCursorInput size={16} /> Create from text
      </button>
      <ol className="pages" onPointerMove={light}>
        {pages.map((page, i) => (
          <li
            key={page.id}
            className={dragging === page.id ? 'dragging' : over === page.id ? 'drop' : undefined}
            style={{ '--i': Math.min(i, 6) } as CSSProperties}
            draggable={renaming !== page.id}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', page.name)
              setDragging(page.id)
            }}
            onDragOver={(e) => {
              if (!dragging) return
              e.preventDefault()
              setOver(page.id)
            }}
            onDrop={(e) => {
              if (!dragging) return
              e.preventDefault()
              onMove(dragging, i)
            }}
            onDragEnd={() => {
              setDragging(undefined)
              setOver(undefined)
            }}
          >
            <button type="button" className="cover" aria-current={page.id === activeId ? 'page' : undefined} aria-label={`Open ${page.name}`} onClick={() => onSelect(page.id)}>
              {thumbs[page.id] ? <Thumb src={thumbs[page.id]!} /> : <span>Empty page</span>}
            </button>
            <div className="caption">
              {renaming === page.id ? (
                <NameInput
                  value={page.name}
                  label="Page name"
                  onDone={(name) => {
                    setRenaming(undefined)
                    if (name) onRename(page.id, name)
                  }}
                />
              ) : (
                <span title={page.name} onDoubleClick={() => setRenaming(page.id)}>{page.name}</span>
              )}
              <Menu
                label={`Actions for ${page.name}`}
                className="icon-button small"
                items={[
                  { label: 'Rename', run: () => setRenaming(page.id) },
                  { label: 'Duplicate', run: () => onDuplicate(page.id) },
                  { label: 'Move up', disabled: i === 0, run: () => onMove(page.id, i - 1) },
                  { label: 'Move down', disabled: i === pages.length - 1, run: () => onMove(page.id, i + 1) },
                  { label: 'Delete', danger: true, disabled: pages.length === 1, run: () => onDelete(page.id) },
                ]}
              >
                <MoreHorizontal size={16} />
              </Menu>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
