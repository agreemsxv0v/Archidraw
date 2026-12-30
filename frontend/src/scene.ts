// Everything that turns files into page content, and page content into files.
import {
  convertToExcalidrawElements,
  exportToCanvas,
  exportToSvg,
  FONT_FAMILY,
  restoreElements,
} from '@excalidraw/excalidraw'
import type { ExcalidrawElementSkeleton } from '@excalidraw/excalidraw/data/transform'
import type { ExcalidrawElement, FileId } from '@excalidraw/excalidraw/element/types'
import type { BinaryFileData, BinaryFiles, DataURL } from '@excalidraw/excalidraw/types'
import type { CustomIcon, IconImage, NewPage, PageContent, Project, View } from './db'
import { readPaths } from './paths'

const MAX_IMAGE_SIDE = 3000
const MAX_EXPORT_SIDE = 5000
const BLANK = { width: 1123, height: 794 } // A4 landscape at 96 dpi

export const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
const isSvg = (file: File) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)
const baseName = (name: string) => name.replace(/\.[^.]+$/, '') || name

type Picture = { file: BinaryFileData; width: number; height: number }

export const toFile = (dataURL: string, mimeType: BinaryFileData['mimeType']): BinaryFileData => ({
  id: crypto.randomUUID() as string as FileId,
  dataURL: dataURL as DataURL,
  mimeType,
  created: Date.now(),
})

export const svgDataUrl = (svg: string) => {
  let binary = ''
  for (const byte of new TextEncoder().encode(svg)) binary += String.fromCharCode(byte)
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

async function readSvg(file: File): Promise<Picture> {
  const svg = new DOMParser().parseFromString(await file.text(), 'image/svg+xml').documentElement
  if (svg.nodeName !== 'svg') throw new Error(`"${file.name}" isn't a valid SVG.`)
  // Without a fixed size, browsers disagree on how big an SVG image is.
  const box = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  const size = (name: string, fallback?: number) => {
    const raw = svg.getAttribute(name) ?? ''
    const value = raw.endsWith('%') ? NaN : parseFloat(raw)
    return value > 0 ? value : fallback && fallback > 0 ? fallback : 600
  }
  const width = size('width', box?.[2])
  const height = size('height', box?.[3])
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  return { file: toFile(svgDataUrl(new XMLSerializer().serializeToString(svg)), 'image/svg+xml'), width, height }
}

async function readImage(file: File, maxSide = MAX_IMAGE_SIDE): Promise<Picture> {
  if (isSvg(file)) return readSvg(file)
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(`"${file.name}" isn't an image this browser can open.`)
  })
  const { width, height } = bitmap
  const scale = Math.min(1, maxSide / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  // Photos stay JPEG; everything else becomes PNG to keep transparency and sharp edges.
  const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  return { file: toFile(canvas.toDataURL(type, 0.92), type), width: canvas.width, height: canvas.height }
}

/** A locked background picture, so drawing on top never drags it around. */
function picturePage(name: string, { file, width, height }: Picture): NewPage {
  const elements = convertToExcalidrawElements([
    { type: 'image', x: 0, y: 0, width, height, fileId: file.id, status: 'saved', locked: true },
  ])
  return { name, elements, files: { [file.id]: file } }
}

async function readPdf(file: File, onProgress: (text: string) => void): Promise<NewPage[]> {
  const [pdfjs, { default: workerSrc }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: '/vendor/pdfjs/cmaps/',
    standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
    wasmUrl: '/vendor/pdfjs/wasm/',
    iccUrl: '/vendor/pdfjs/iccs/',
  })
  try {
    const pdf = await task.promise.catch((error: Error) => {
      throw new Error(
        error.name === 'PasswordException'
          ? `"${file.name}" is password protected. Remove the password and import it again.`
          : `"${file.name}" couldn't be read as a PDF.`,
      )
    })
    const pages: NewPage[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      onProgress(`Importing page ${n} of ${pdf.numPages}`)
      const page = await pdf.getPage(n)
      const size = page.getViewport({ scale: 96 / 72 })
      const sharpness = Math.min(2, MAX_IMAGE_SIDE / Math.max(size.width, size.height))
      const viewport = page.getViewport({ scale: (96 / 72) * sharpness })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      const picture = toFile(canvas.toDataURL('image/jpeg', 0.92), 'image/jpeg')
      const name = pdf.numPages === 1 ? baseName(file.name) : `${baseName(file.name)} ${n}`
      pages.push(picturePage(name, { file: picture, width: size.width, height: size.height }))
      page.cleanup()
    }
    return pages
  } finally {
    await task.destroy()
  }
}

/** Turns images and PDFs into pages: one per image, one per PDF page. */
export async function filesToPages(files: File[], onProgress: (text: string) => void) {
  const pages: NewPage[] = []
  for (const file of files) {
    onProgress(`Importing ${file.name}`)
    if (isPdf(file)) pages.push(...(await readPdf(file, onProgress)))
    else pages.push(picturePage(baseName(file.name), await readImage(file)))
  }
  for (const page of pages) page.thumb = await makeThumb(page)
  return pages
}

export type Placed = { elements: ExcalidrawElement[]; files: BinaryFileData[]; groupIds: string[] }

/** Images laid out in a row, centred on (cx, cy), to add to the open page. */
export async function placeImages(files: File[], cx: number, cy: number): Promise<Placed> {
  const pictures = await Promise.all(files.map((file) => readImage(file)))
  const sized = pictures.map((p) => {
    const fit = Math.min(1, 900 / Math.max(p.width, p.height))
    return { file: p.file, width: p.width * fit, height: p.height * fit }
  })
  const gap = 40
  let x = cx - (sized.reduce((sum, p) => sum + p.width, 0) + gap * (sized.length - 1)) / 2
  const skeletons = sized.map(({ file, width, height }) => {
    const left = x
    x += width + gap
    return { type: 'image' as const, x: left, y: cy - height / 2, width, height, fileId: file.id, status: 'saved' as const }
  })
  return { elements: convertToExcalidrawElements(skeletons), files: pictures.map((p) => p.file), groupIds: [] }
}

export const NODE = { width: 150, height: 112 }

export type IconChoice = { label: string; color: string; image: IconImage }

/** The box, label and icon that make up one architecture component. */
export function nodeSkeleton({ id, label, color, file, cx, cy, aspect = 1 }: {
  id: string
  label: string
  color: string
  file: BinaryFileData
  cx: number
  cy: number
  aspect?: number
}): ExcalidrawElementSkeleton[] {
  const y = cy - NODE.height / 2
  // Fit the icon inside a space 88 wide and 44 high.
  const height = Math.min(44, 88 / aspect)
  const width = height * aspect
  const groupIds = [id]
  return [
    {
      type: 'rectangle',
      id,
      x: cx - NODE.width / 2,
      y,
      ...NODE,
      groupIds,
      strokeColor: color,
      backgroundColor: '#ffffff',
      fillStyle: 'solid',
      strokeWidth: 2,
      roughness: 0,
      roundness: { type: 3 },
      label: {
        text: label,
        // Keeps long names below the icon.
        fontSize: label.length > 30 ? 12 : 16,
        fontFamily: FONT_FAMILY.Nunito,
        verticalAlign: 'bottom',
        strokeColor: '#1b2333',
        groupIds,
      },
    },
    {
      type: 'image',
      x: cx - width / 2,
      y: y + 40 - height / 2,
      width,
      height,
      groupIds,
      fileId: file.id,
      status: 'saved',
    },
  ]
}

/** A labelled architecture box. Arrows attach to the box and follow it. */
export function placeNode({ label, color, image }: IconChoice, cx: number, cy: number): Placed {
  const file = toFile(image.dataURL, image.mimeType)
  const id = crypto.randomUUID()
  const elements = convertToExcalidrawElements(
    nodeSkeleton({ id, label, color, file, cx, cy, aspect: image.width / image.height }),
  )
  return { elements, files: [file], groupIds: [id] }
}

/** Reads an uploaded picture as a reusable icon, named after its file. */
export async function readIcon(file: File): Promise<CustomIcon> {
  const { file: data, width, height } = await readImage(file, 256)
  const label = baseName(file.name).replace(/[-_]+/g, ' ').trim().slice(0, 40) || 'Icon'
  return { id: crypto.randomUUID(), label, image: { dataURL: data.dataURL, mimeType: data.mimeType, width, height } }
}

/** Text is measured as it is created, so its font has to be there first. */
export async function loadLabelFont() {
  await exportToCanvas({
    elements: convertToExcalidrawElements([{ type: 'text', x: 0, y: 0, text: 'Aa', fontFamily: FONT_FAMILY.Nunito }]),
    files: {},
  })
}

const exportState = (page: PageContent) => ({
  exportBackground: true,
  viewBackgroundColor: page.view?.viewBackgroundColor ?? '#ffffff',
})

export async function makeThumb(page: PageContent, size = 320) {
  const elements = page.elements.filter((el) => !el.isDeleted)
  if (!elements.length) return undefined
  const canvas = await exportToCanvas({
    elements,
    files: page.files,
    appState: exportState(page),
    maxWidthOrHeight: size,
  })
  return canvas.toDataURL('image/jpeg', 0.8)
}

async function renderPage(page: PageContent) {
  const canvas = await exportToCanvas({
    elements: page.elements.filter((el) => !el.isDeleted),
    files: page.files,
    appState: exportState(page),
    exportPadding: 24,
    getDimensions: (width: number, height: number) => {
      const scale = Math.min(2, MAX_EXPORT_SIDE / Math.max(width, height))
      return { width: width * scale, height: height * scale, scale }
    },
  })
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!png) throw new Error('This page is too large to export. Try splitting it into two pages.')
  return { png, width: canvas.width / 2, height: canvas.height / 2 }
}

export function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'archidraw'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

const requireContent = (page: PageContent) => {
  if (!page.elements.some((el) => !el.isDeleted)) throw new Error('This page is empty. Draw something first.')
}

export async function exportPng(page: PageContent, name: string) {
  requireContent(page)
  download((await renderPage(page)).png, `${name}.png`)
}

export async function exportSvg(page: PageContent, name: string) {
  requireContent(page)
  const svg = await exportToSvg({
    elements: page.elements.filter((el) => !el.isDeleted),
    files: page.files,
    appState: exportState(page),
    exportPadding: 24,
  })
  download(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }), `${name}.svg`)
}

export async function exportPagePdf(page: PageContent, name: string, onProgress: (text: string) => void) {
  requireContent(page)
  await writePdf(name, 1, async () => page, onProgress)
}

/** Gets a page's content, including changes that aren't stored yet. */
export type ReadPage = (pageId: string) => Promise<PageContent>

export const exportPdf = (project: Project, readPage: ReadPage, onProgress: (text: string) => void) =>
  writePdf(project.name, project.pages.length, (i) => readPage(project.pages[i].id), onProgress)

async function writePdf(name: string, count: number, readPage: (index: number) => Promise<PageContent>, onProgress: (text: string) => void) {
  const { PDFDocument } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setTitle(name)
  for (let i = 0; i < count; i++) {
    onProgress(`Exporting page ${i + 1} of ${count}`)
    const page = await readPage(i)
    if (!page.elements.length) {
      pdf.addPage([BLANK.width * 0.75, BLANK.height * 0.75])
      continue
    }
    const { png, width, height } = await renderPage(page)
    const image = await pdf.embedPng(await png.arrayBuffer())
    const size: [number, number] = [width * 0.75, height * 0.75]
    pdf.addPage(size).drawImage(image, { x: 0, y: 0, width: size[0], height: size[1] })
  }
  const bytes = await pdf.save()
  download(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), `${name}.pdf`)
}

export async function exportProjectFile(project: Project, readPage: ReadPage) {
  const pages = []
  for (const { id, name } of project.pages) pages.push({ name, ...(await readPage(id)) })
  const json = JSON.stringify({ type: 'archidraw', version: 1, name: project.name, pages })
  download(new Blob([json], { type: 'application/json' }), `${project.name}.archidraw`)
}

/** Keeps only the saved view settings that make sense, as a damaged file could break the editor. */
function readView(raw: Record<string, unknown> | null | undefined): View {
  const { scrollX, scrollY, viewBackgroundColor, gridModeEnabled } = raw ?? {}
  const zoom = (raw?.zoom as { value?: unknown } | null | undefined)?.value
  const view: View = {}
  if (Number.isFinite(scrollX) && Number.isFinite(scrollY) && typeof zoom === 'number' && zoom >= 0.1 && zoom <= 30) {
    Object.assign(view, { scrollX, scrollY, zoom: { value: zoom } })
  }
  if (typeof viewBackgroundColor === 'string') view.viewBackgroundColor = viewBackgroundColor
  if (typeof gridModeEnabled === 'boolean') view.gridModeEnabled = gridModeEnabled
  const paths = readPaths(raw?.paths)
  if (paths.length) view.paths = paths
  return view
}

const readFiles = (raw: unknown): BinaryFiles =>
  Object.fromEntries(
    Object.entries((raw ?? {}) as Record<string, Partial<BinaryFileData> | null>).filter(
      ([id, file]) => file?.id === id && typeof file.dataURL === 'string' && file.dataURL.startsWith('data:image/'),
    ),
  ) as BinaryFiles

export async function readProjectFile(file: File): Promise<{ name: string; pages: NewPage[] }> {
  const invalid = () => new Error(`"${file.name}" isn't an Archidraw project file.`)
  let data
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw invalid()
  }
  if (data?.type !== 'archidraw' || !Array.isArray(data.pages) || !data.pages.length) throw invalid()
  if (data.version !== 1) throw new Error(`"${file.name}" was made with a newer version of Archidraw.`)
  const pages: NewPage[] = []
  for (const [i, raw] of data.pages.entries()) {
    if (!Array.isArray(raw?.elements)) throw invalid()
    let elements
    try {
      elements = restoreElements(raw.elements, null)
    } catch {
      throw invalid()
    }
    const page: NewPage = {
      name: String(raw.name || `Page ${i + 1}`),
      elements,
      files: readFiles(raw.files),
      view: readView(raw.view),
    }
    page.thumb = await makeThumb(page)
    pages.push(page)
  }
  return { name: String(data.name || baseName(file.name)), pages }
}
