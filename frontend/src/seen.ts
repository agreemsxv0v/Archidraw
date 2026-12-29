// How many comments of each project have been looked at in this browser.
const KEY = 'archidraw-seen-comments'

function read(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

export const newComments = (projectId: string, count = 0) => Math.max(0, count - (read()[projectId] ?? 0))

export const markSeen = (projectId: string, count: number) => localStorage.setItem(KEY, JSON.stringify({ ...read(), [projectId]: count }))
