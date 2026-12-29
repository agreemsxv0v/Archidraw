// Play mode as an MP4 video, made picture by picture, so a slow computer only makes it take longer.
import { exportToCanvas } from '@excalidraw/excalidraw'
import type { ExcalidrawArrowElement, ExcalidrawElement, ExcalidrawFrameLikeElement, NonDeleted } from '@excalidraw/excalidraw/element/types'
import type { BinaryFiles } from '@excalidraw/excalidraw/types'
import type { PageContent } from './db'
import { pathOf, planFlow, type Flow, type Picked } from './flow'
import { drawLights, fade } from './lights'
import { usablePaths } from './paths'
import { download } from './scene'

/** One part of a video: what is lit, and the name shown with it. */
export type Shot = { pick?: Picked; name?: string }

const FPS = 30
/** How long one shot may take, in seconds. Longer ones run faster. */
const LONGEST = 12
const SHORTEST = 3.5
const BLEND = 0.5
/** Bits a second. */
const BITRATE = 8_000_000
/** Every picture is read back for the video, which is slow from the graphics card's memory. */
const MEMORY: CanvasRenderingContext2DSettings = { willReadFrequently: true }

/** What the dark theme does to a drawing, and to photos so that they still look right after it. Both as in Excalidraw. */
const DARK = 'invert(93%) hue-rotate(180deg)'
const PHOTO = 'invert(100%) hue-rotate(180deg) saturate(1.25)'

type Bounds = { left: number; top: number; right: number; bottom: number }

function boundsOf(elements: readonly ExcalidrawElement[], paths: Flow['trips'][number]['path'][]): Bounds {
  const spots = [
    ...elements.flatMap((el) => {
      // Lines start anywhere, and may run to the left or up.
      if (el.type === 'arrow') return pathOf(el as ExcalidrawArrowElement)
      if ('points' in el) return el.points.map(([x, y]) => [el.x + x, el.y + y])
      return [[el.x, el.y], [el.x + el.width, el.y + el.height]]
    }),
    ...paths.flat(),
  ]
  const [xs, ys] = [0, 1].map((k) => spots.map((p) => p[k]))
  const least = (all: number[]) => all.reduce((a, b) => Math.min(a, b), Infinity)
  const most = (all: number[]) => all.reduce((a, b) => Math.max(a, b), -Infinity)
  return { left: least(xs), top: least(ys), right: most(xs), bottom: most(ys) }
}

/** The whole page, then each saved path. */
export const allShots = (page: PageContent): Shot[] => [
  {}, ...usablePaths(page.view?.paths ?? [], page.elements).map(({ pick, name }) => ({ pick, name })),
]

/** The colour as the dark theme shows it. */
function shownColor(color: string, dark: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d', MEMORY)!
  if (dark) context.filter = DARK
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, 1, 1)
  context.fillStyle = color
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return { css: `rgb(${r} ${g} ${b})`, isDark: r * 0.3 + g * 0.59 + b * 0.11 < 128 }
}

async function turnPhotos(files: BinaryFiles): Promise<BinaryFiles> {
  const turned = await Promise.all(Object.entries(files).map(async ([id, file]) => {
    if (file.mimeType === 'image/svg+xml') return [id, file]
    const image = new Image()
    image.src = file.dataURL
    // One that can't be read is left out of the drawing too.
    if (!(await image.decode().then(() => true, () => false))) return [id, file]
    const small = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * small))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * small))
    const context = canvas.getContext('2d')!
    context.filter = PHOTO
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return [id, { ...file, mimeType: 'image/png', dataURL: canvas.toDataURL('image/png') }]
  }))
  return Object.fromEntries(turned)
}

export async function exportVideo(page: PageContent, shots: Shot[], wantDark: boolean, name: string, onProgress: (text: string) => void) {
  const elements = page.elements.filter((el) => !el.isDeleted) as NonDeleted<ExcalidrawElement>[]
  const flows = shots.map(({ pick }) => planFlow(elements, pick))
  if (!flows.some((flow) => flow.trips.length)) throw new Error('There are no arrows on this page yet. Connect your boxes with arrows to make a video.')
  onProgress('Making the video…')

  const { BufferTarget, CanvasSource, getFirstEncodableVideoCodec, Mp4OutputFormat, Output } = await import('mediabunny')
  const whole = boundsOf(elements, [])
  const upright = whole.bottom - whole.top > (whole.right - whole.left) * 1.3
  let found: { width: number; height: number; codec: NonNullable<Awaited<ReturnType<typeof getFirstEncodableVideoCodec>>> } | undefined
  for (const [long, short] of [[1920, 1080], [1280, 720]]) {
    const [width, height] = upright ? [short, long] : [long, short]
    // H.264 plays everywhere, so the others are only for browsers without it.
    const codec = found ? null : await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height, bitrate: BITRATE })
    if (codec) found = { width, height, codec }
  }
  if (!found) throw new Error("This browser can't make videos. Please try the newest Chrome, Edge or Safari on a computer.")
  const { width, height, codec } = found

  const make = (w = width, h = height) => Object.assign(document.createElement('canvas'), { width: w, height: h })
  const canvas = make()
  const context = canvas.getContext('2d', MEMORY)!
  // Browsers without filters can't draw the dark theme.
  const dark = wantDark && 'filter' in context
  const files = dark ? await turnPhotos(page.files) : page.files
  const paper = page.view?.viewBackgroundColor ?? '#ffffff'
  const back = shownColor(paper === 'transparent' ? '#ffffff' : paper, dark)
  const title = getComputedStyle(document.documentElement).getPropertyValue('--title') || 'sans-serif'
  await document.fonts.load(`600 40px ${title}`)
  const px = Math.min(width, height) / 1080

  /** Everything about a shot that doesn't move, and how to draw the rest. */
  const prepare = async (shot: Shot, flow: Flow) => {
    const seen = flow.focus ? boundsOf(flow.focus.shapes, flow.focus.paths) : whole
    const room = { x: 70 * px, top: 70 * px, bottom: 150 * px }
    const zoom = Math.min(2.2 * px, (width - room.x * 2) / Math.max(1, seen.right - seen.left), (height - room.top - room.bottom) / Math.max(1, seen.bottom - seen.top))
    const x = (seen.left + seen.right) / 2 - width / 2 / zoom
    const y = (seen.top + seen.bottom) / 2 - (height - room.bottom + room.top) / 2 / zoom
    // Excalidraw cuts a picture to a frame, so an invisible one is what the camera sees.
    const camera = {
      id: 'camera', type: 'frame', name: null, x, y, width: width / zoom, height: height / zoom, angle: 0, strokeColor: 'transparent', backgroundColor: 'transparent',
      fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid', roundness: null, roughness: 0, opacity: 100, seed: 1, version: 1, versionNonce: 1, index: null,
      isDeleted: false, groupIds: [], frameId: null, boundElements: null, updated: 1, link: null, locked: false,
    } as unknown as ExcalidrawFrameLikeElement
    // On a big page lines would be thinner than a pixel, and vanish on a smaller screen.
    const least = (2.4 * px) / zoom
    const visible = elements.map((el) => {
      const wanted = el.type === 'arrow' || el.type === 'line' ? least : least * 0.8
      return el.type === 'text' || el.type === 'image' || el.strokeWidth >= wanted ? el : { ...el, strokeWidth: wanted }
    })
    const drawing = await exportToCanvas({
      elements: visible, files, exportingFrame: camera, exportPadding: 0,
      appState: { exportBackground: true, viewBackgroundColor: paper, exportWithDarkMode: false },
      getDimensions: () => ({ width, height, scale: zoom }),
    })
    const still = make()
    const on = still.getContext('2d', MEMORY)!
    on.fillStyle = back.css
    on.fillRect(0, 0, width, height)
    // Excalidraw's own dark pictures filter every single line, which takes minutes for a big page. This does it once.
    if (dark) on.filter = DARK
    on.drawImage(drawing, 0, 0, width, height)
    if (dark) on.filter = 'none'
    const veil = make()
    fade(veil, flow.focus, back.css, zoom, -x, -y, width, height)
    on.drawImage(veil, 0, 0)

    const text = back.isDark ? '#ffffff' : '#14233f'
    on.textBaseline = 'middle'
    if (shot.name) {
      on.font = `600 ${44 * px}px ${title}`
      const wide = Math.min(on.measureText(shot.name).width, width - 160 * px)
      on.fillStyle = back.css
      on.globalAlpha = 0.85
      on.fillRect((width - wide) / 2 - 28 * px, height - 118 * px, wide + 56 * px, 76 * px)
      on.globalAlpha = 1
      on.fillStyle = text
      on.textAlign = 'center'
      on.fillText(shot.name, width / 2, height - 80 * px, wide)
    }
    on.font = `600 ${22 * px}px ${title}`
    on.textAlign = 'right'
    on.globalAlpha = 0.55
    on.fillStyle = text
    on.fillText('Made with Archidraw', width - 28 * px, height - 26 * px)

    const end = flow.trips.reduce((last, trip) => Math.max(last, trip.start + trip.duration), 0) + 0.8
    // Short ones go round again.
    const run = flow.focus ? flow.period * Math.max(1, Math.round(SHORTEST / flow.period)) : Math.max(end, SHORTEST)
    const length = Math.min(LONGEST, run)
    const lights = make()
    const onLights = lights.getContext('2d', MEMORY)!
    const draw = (time: number, alpha: number) => {
      onLights.setTransform(1, 0, 0, 1, 0, 0)
      onLights.globalAlpha = 1
      onLights.clearRect(0, 0, width, height)
      onLights.strokeStyle = onLights.fillStyle = back.isDark ? '#ffc845' : '#e39a00'
      // As on a screen of this size, so the lights aren't thin.
      const scale = 1.6 * px
      drawLights(onLights, flow, (time * run) / length, zoom / scale, () => onLights.setTransform(zoom, 0, 0, zoom, -x * zoom, -y * zoom))
      context.globalAlpha = alpha
      context.drawImage(still, 0, 0)
      context.drawImage(lights, 0, 0)
      context.globalAlpha = 1
    }
    return { draw, length }
  }

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const source = new CanvasSource(canvas, { codec, bitrate: BITRATE })
  output.addVideoTrack(source, { frameRate: FPS })
  await output.start()
  try {
    let frame = 0
    let last: { draw: (time: number, alpha: number) => void; length: number } | undefined
    const used = shots.map((shot, i) => ({ shot, flow: flows[i] })).filter(({ flow }) => flow.trips.length)
    for (const [i, { shot, flow }] of used.entries()) {
      const now = await prepare(shot, flow)
      const frames = Math.round(now.length * FPS)
      for (let n = 0; n < frames; n++) {
        const time = n / FPS
        if (last && time < BLEND) last.draw(last.length + time, 1)
        now.draw(time, last ? Math.min(1, time / BLEND) : 1)
        await source.add(frame / FPS, 1 / FPS)
        frame++
        if (n % 10) continue
        onProgress(`Making the video… ${Math.round(((i + n / frames) / used.length) * 100)}%`)
        // Lets the page stay usable meanwhile.
        await new Promise((resolve) => setTimeout(resolve))
      }
      last = now
    }
    await output.finalize()
  } catch (error) {
    await output.cancel().catch(() => {})
    throw error
  }
  download(new Blob([output.target.buffer!], { type: 'video/mp4' }), `${name}.mp4`)
}
