import type { AppState } from '@excalidraw/excalidraw/types'

/**
 * Excalidraw's help window puts the keyboard on one of its links. Those are hidden (see index.css), so this
 * puts it on the window itself. Without that, Escape wouldn't close it.
 */
export function focusHelp({ openDialog }: Pick<AppState, 'openDialog'>) {
  if (openDialog?.name !== 'help') return
  setTimeout(() => {
    const window = document.querySelector<HTMLElement>('.HelpDialog .Modal__content')
    if (!window || window.contains(document.activeElement)) return
    window.style.outline = 'none'
    // Nothing else in it can be reached, except the close button on phones.
    window.onkeydown = (event) => {
      if (event.key !== 'Tab') return
      event.preventDefault()
      window.querySelector<HTMLElement>('.Dialog__close')?.focus()
    }
    window.focus()
  })
}
