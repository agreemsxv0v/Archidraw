import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

export type MenuItem = { label: string; hint?: string; danger?: boolean; disabled?: boolean; run: () => void }

/** A button that opens a small list of actions. */
export function Menu({ label, className, children, items }: {
  label: string
  className: string
  children: ReactNode
  items: MenuItem[]
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    addEventListener('pointerdown', close, true)
    return () => removeEventListener('pointerdown', close, true)
  }, [open])

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) return
    event.stopPropagation()
    if (event.key === 'Escape') {
      setOpen(false)
      root.current?.querySelector('button')?.focus()
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const buttons = [...list.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      const step = event.key === 'ArrowDown' ? 1 : -1
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      buttons[(at + step + buttons.length) % buttons.length]?.focus()
    }
  }

  return (
    <div className="menu" ref={root} onKeyDown={onKeyDown}>
      <button type="button" className={className} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {children}
      </button>
      {open && (
        <div className="menu-list" role="menu" ref={list}>
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={item.danger ? 'danger' : undefined}
              onClick={() => {
                setOpen(false)
                item.run()
              }}
            >
              {item.label}
              {item.hint && <small>{item.hint}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** A small window over the page. */
export function Dialog({ title, wide, roomy, onClose, children }: {
  title: string
  wide?: boolean
  /** As wide, but for typing in. */
  roomy?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector<HTMLElement>('input, textarea')?.focus()
    return () => element.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className={wide || roomy ? 'dialog' : 'dialog account-dialog'}
      aria-labelledby={titleId}
      // Keeps typing here from reaching the drawing's shortcuts.
      onKeyDown={(e) => e.stopPropagation()}
      // Only where a stray click can't lose something typed.
      onClick={(e) => wide && e.target === dialog.current && onClose()}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="dialog-body">
        <header>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

/** Text that turns into an input for renaming. Enter saves, Escape cancels. */
export function NameInput({ value, label, onDone }: {
  value: string
  label: string
  onDone: (name: string | null) => void
}) {
  const finished = useRef(false)
  const finish = (name: string | null) => {
    if (finished.current) return
    finished.current = true
    const trimmed = name?.trim()
    onDone(trimmed && trimmed !== value ? trimmed : null)
  }
  return (
    <input
      className="name-input"
      aria-label={label}
      defaultValue={value}
      maxLength={120}
      autoFocus
      onFocus={(e) => e.target.select()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(e.currentTarget.value)
        if (e.key === 'Escape') finish(null)
      }}
    />
  )
}

/** Opens the system file picker. Resolves to nothing if it is cancelled. */
export function pickFiles(accept: string, multiple: boolean) {
  return new Promise<File[]>((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.onchange = () => resolve([...(input.files ?? [])])
    input.oncancel = () => resolve([])
    input.click()
  })
}

export const messageOf = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'Browser storage is full. Delete projects you no longer need, then try again.'
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}
