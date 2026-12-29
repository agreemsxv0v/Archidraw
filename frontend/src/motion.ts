import type { PointerEvent } from 'react'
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

/** Tells each card where the pointer is, for the light on its edge and its tilt. */
export function light({ currentTarget, clientX, clientY, pointerType }: PointerEvent<HTMLElement>) {
  if (pointerType === 'touch') return
  const cards = [...currentTarget.children] as HTMLElement[]
  const boxes = cards.map((card) => card.getBoundingClientRect())
  cards.forEach(({ style }, i) => {
    const x = clientX - boxes[i].left
    const y = clientY - boxes[i].top
    style.setProperty('--x', `${x}px`)
    style.setProperty('--y', `${y}px`)
    const part = (at: number, size: number) => Math.min(1, Math.max(0, at / size)) - 0.5
    style.setProperty('--tilt-x', `${-6 * part(y, boxes[i].height)}deg`)
    style.setProperty('--tilt-y', `${7 * part(x, boxes[i].width)}deg`)
  })
}
