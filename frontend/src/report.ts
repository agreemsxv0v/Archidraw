// Lets us know when something breaks for someone. Sends what went wrong and where in the code, but
// nothing they drew, typed or named.

/** Set by the build, to tell versions apart. */
declare const __BUILD__: string

/** Not our mistakes: no connection, a full disk, or something cancelled on purpose. */
const EXPECTED =
  /failed to fetch|load failed|networkerror|network request|dynamically imported module|importing a module|unable to preload|aborted|aborterror|quotaexceeded|resizeobserver loop|^script error|can't be reached|play\(\)/i

const seen = new Set<string>()

export const cleaned = (text: string) =>
  text
    // Addresses can hold project ids, and secrets after the #.
    .replace(/(?:https?|blob|data):[^\s)]+/g, (url) => (/^https?:/.test(url) ? url.replace(/^https?:\/\/[^/\s]+/, '').replace(/[?#].*?(?=:\d+(?::\d+)?$|$)/, '') : '(file)'))
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g, '(email)')
    .replace(/[\da-f]{8}-[\da-f]{4}-[\da-f-]{22}/gi, '(id)')
    .replace(/"[^"]*"/g, '"…"')

/** What to send about an error, or nothing if it isn't ours. */
export function describe(error: unknown, origin: string) {
  if (!(error instanceof Error)) return undefined
  const stack = error.stack ?? ''
  if (EXPECTED.test(`${error.name}: ${error.message}`)) return undefined
  // Browser extensions run in our page too.
  if (!stack.includes(origin) || /(?:chrome|moz|safari-web)-extension:/.test(stack)) return undefined
  // Chrome repeats the message at the top of the stack.
  const frames = stack.split('\n').filter((line) => /^\s*at |@/.test(line) && line.includes('/'))
  return { message: cleaned(`${error.name}: ${error.message}`).slice(0, 500), details: cleaned(frames.slice(0, 20).join('\n')) }
}

export function report(error: unknown) {
  const found = describe(error, location.origin)
  if (!import.meta.env.PROD || !found || seen.has(found.message) || seen.size >= 3) return
  seen.add(found.message)
  const details = `${found.details}\n\nVersion ${__BUILD__}\n${navigator.userAgent}`.slice(0, 6000)
  fetch('/api/errors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: found.message, details }),
    credentials: 'omit',
    keepalive: true,
  }).catch(() => {})
}

export function startReporting() {
  addEventListener('error', (event) => report(event.error))
  addEventListener('unhandledrejection', (event) => report(event.reason))
}
