import type { SyntheticEvent } from 'react'

const SIDE = 24

/**
 * Notes a picture's background colour, and tells whether it is a drawing on white,
 * which the dark theme can show as light lines on dark.
 * Photos would turn into negatives, so when in doubt it is not.
 */
function onPaper(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIDE
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return false
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, SIDE, SIDE)
  const { data } = context.getImageData(0, 0, SIDE, SIDE)
  // A page's own colour fills the whole card, instead of a strip across it. Photos have no such colour.
  const [first, ...others] = [0, SIDE - 1, SIDE * (SIDE - 1), SIDE * SIDE - 1].map((i) => [...data.slice(i * 4, i * 4 + 4)])
  const plain = others.every((corner) => corner.every((value, i) => Math.abs(value - first[i]) < 10))
  image.style.setProperty('--paper', plain ? `rgb(${first.slice(0, 3)})` : 'none')
  let white = 0
  let dark = 0
  for (let i = 0; i < data.length; i += 4) {
    const light = (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255
    if (light > 0.88) white++
    else if (light < 0.6) dark++
  }
  return white > SIDE * SIDE * 0.4 && dark < SIDE * SIDE * 0.06
}

const check = ({ currentTarget }: SyntheticEvent<HTMLImageElement>) => {
  currentTarget.dataset.paper = onPaper(currentTarget) ? 'yes' : 'no'
}

/** A small picture of a page. */
export default function Thumb({ src, alt = '' }: { src: string; alt?: string }) {
  return <img src={src} alt={alt} draggable={false} onLoad={check} onError={check} />
}
