import type { BinaryFileData } from '@excalidraw/excalidraw/types'
import type { PageMeta, PageContent, View } from './db'

export type User = { id: string; email: string; name: string; confirm_email: boolean }
export type RemotePage = PageMeta & { version: number }
export type RemoteProject = {
  id: string
  name: string
  folder?: string
  version: number
  created_at: string
  updated_at: string
  pages: RemotePage[]
  /** How many there are. Missing while the server is older than this app. */
  comments?: number
}
export type RemoteScene = { version: number; scene: { elements: PageContent['elements']; view: View | null } }

export type Share = { share_id: string | null; comments?: boolean }
export type SharedProject = { name: string; pages: RemotePage[]; comments?: boolean }
export type Comment = { id: string; page_id: string; name: string; text: string; by_owner: boolean; created_at: string }

/** The server answered, and the answer was no. */
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** The server couldn't be reached, or isn't working. Worth trying again later. */
export class Unreachable extends Error {
  constructor() {
    super("The cloud can't be reached right now. Please try again in a minute.")
  }
}

// Free servers sleep when nobody uses them, and take about a minute to wake up.
const TIMEOUT = 100_000

async function request(method: string, path: string, body?: BodyInit, type = 'application/json') {
  let response: Response
  try {
    response = await fetch(`/api${path}`, {
      method,
      body,
      headers: body === undefined ? undefined : { 'Content-Type': type },
      signal: AbortSignal.timeout(TIMEOUT),
    })
  } catch {
    throw new Unreachable()
  }
  if (response.ok) return response
  // Anything that isn't our own JSON comes from something in between, not from our server.
  const detail = await response.json().then((data) => data?.detail, () => undefined)
  if (response.status >= 500 || typeof detail !== 'string') throw new Unreachable()
  throw new ApiError(response.status, detail)
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await request(method, path, body === undefined ? undefined : JSON.stringify(body))
  return response.json().catch(() => {
    throw new Unreachable()
  })
}

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

async function image(path: string, id: string): Promise<BinaryFileData> {
  const blob = await (await request('GET', path)).blob()
  return { id, dataURL: await toDataUrl(blob), mimeType: blob.type, created: Date.now() } as BinaryFileData
}

export const api = {
  me: () => json<User>('GET', '/auth/me'),
  login: (email: string, password: string) => json<User>('POST', '/auth/login', { email, password }),
  signup: (name: string, email: string, password: string) => json<User>('POST', '/auth/signup', { name, email, password }),
  /** Sends an email with a link, if the address has an account. */
  forgot: (email: string) => request('POST', '/auth/forgot', JSON.stringify({ email })),
  reset: (token: string, password: string) => json<User>('POST', '/auth/reset', { token, password }),
  /** Sends the confirmation email again, to a corrected address if one is given. */
  sendConfirmation: (email?: string) => json<User>('POST', '/auth/confirm/send', { email }),
  confirm: (token: string) => request('POST', '/auth/confirm', JSON.stringify({ token })),
  logout: () => request('POST', '/auth/logout'),
  deleteAccount: (password: string) => request('POST', '/auth/delete', JSON.stringify({ password })),

  listProjects: () => json<RemoteProject[]>('GET', '/projects'),
  getProject: (id: string) => json<RemoteProject>('GET', `/projects/${id}`),
  saveProject: (id: string, body: { base_version: number; name: string; folder: string; pages: PageMeta[] }) =>
    json<RemoteProject>('PUT', `/projects/${id}`, body),
  deleteProject: (id: string) => request('DELETE', `/projects/${id}`),

  getPage: (projectId: string, pageId: string) => json<RemoteScene>('GET', `/projects/${projectId}/pages/${pageId}`),
  savePage: (projectId: string, pageId: string, body: { base_version: number; elements: unknown; view: unknown }) =>
    json<{ version: number; missing_files: string[] }>('PUT', `/projects/${projectId}/pages/${pageId}`, body),

  saveFile: async (projectId: string, { id, dataURL, mimeType }: BinaryFileData) => {
    const blob = await (await fetch(dataURL)).blob()
    await request('PUT', `/projects/${projectId}/files/${id}`, blob, mimeType)
  },
  getFile: (projectId: string, id: string) => image(`/projects/${projectId}/files/${id}`, id),

  /** The id in a project's view-only link, or null if it isn't shared. */
  getShare: (projectId: string) => json<Share>('GET', `/projects/${projectId}/share`),
  share: (projectId: string, comments: boolean) => json<Share>('PUT', `/projects/${projectId}/share`, { comments }),
  unshare: (projectId: string) => request('DELETE', `/projects/${projectId}/share`),

  getComments: (projectId: string) => json<Comment[]>('GET', `/projects/${projectId}/comments`),
  addComment: (projectId: string, page_id: string, text: string) => json<Comment>('POST', `/projects/${projectId}/comments`, { page_id, text }),
  deleteComment: (projectId: string, id: string) => request('DELETE', `/projects/${projectId}/comments/${id}`),

  // For anyone with the link.
  getShared: (shareId: string) => json<SharedProject>('GET', `/shared/${shareId}`),
  getSharedPage: (shareId: string, pageId: string) => json<RemoteScene>('GET', `/shared/${shareId}/pages/${pageId}`),
  getSharedFile: (shareId: string, id: string) => image(`/shared/${shareId}/files/${id}`, id),
  getSharedComments: (shareId: string) => json<Comment[]>('GET', `/shared/${shareId}/comments`),
  addSharedComment: (shareId: string, page_id: string, name: string, text: string) =>
    json<Comment>('POST', `/shared/${shareId}/comments`, { page_id, name, text }),
}
