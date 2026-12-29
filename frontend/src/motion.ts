import { flushSync } from 'react-dom'

export const prefersStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** A phone held upright. The same width as in index.css. */
export const onPhone = () => matchMedia('(max-width: 500px)').matches

/** Blends what is on screen before and after a change, where the browser can. */
export function blend(change: () => void) {
  if (!document.startViewTransition || prefersStill()) return change()
  // Skipped blends, such as in a hidden tab, still make the change.
  document.startViewTransition(() => flushSync(change)).ready.catch(() => {})
}
