// Runs on Cloudflare Pages. Passes /api requests to the backend, so the browser sees one address
// for both and the login cookie works.
type Context = { request: Request; env: { BACKEND_URL?: string; PROXY_SECRET?: string } }

export const onRequest = ({ request, env }: Context) => {
  if (!env.BACKEND_URL || !env.PROXY_SECRET) {
    return Response.json({ detail: "The cloud isn't set up yet." }, { status: 503 })
  }
  const { pathname, search } = new URL(request.url)
  const target = new URL(env.BACKEND_URL)
  target.pathname = pathname
  target.search = search
  const forwarded = new Request(target, request)
  forwarded.headers.set('X-Proxy-Secret', env.PROXY_SECRET)
  forwarded.headers.set('X-Client-IP', request.headers.get('CF-Connecting-IP') ?? '')
  return fetch(forwarded, { redirect: 'manual' })
}
