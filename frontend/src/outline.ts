// Reads a diagram written as lines of text, such as "API -> Database: saves orders".
import { COMPONENTS } from './icons'

export type Outline = {
  boxes: { id: string; label: string; icon: string }[]
  arrows: { from: string; to: string; label?: string; both?: boolean; dashed?: boolean }[]
  down?: boolean
}

export const MAX_BOXES = 150

const labels = COMPONENTS.flatMap((g) => g.items.map((c) => c.label))
const technologies = new Set(
  COMPONENTS.filter((g) => ['Technologies', 'AWS', 'Azure', 'Google Cloud'].includes(g.title)).flatMap((g) => g.items.map((c) => c.label)),
)

/** Other words for the icons. */
export const WORDS: Record<string, string> = {
  Browser: 'website|site|webpage',
  'Web app': 'web|frontend|front end|app|ui',
  'Mobile app': 'mobile|phone|ios|iphone',
  User: 'customer|client|admin|person|visitor|buyer|seller',
  Users: 'customers|clients|people|team|visitors',
  Cloud: 'internet',
  'Load balancer': 'lb|balancer|proxy|ingress',
  'API gateway': 'gateway',
  Webhook: 'webhooks|callback',
  Server: 'api|backend|back end|host|vm',
  Service: 'services|microservice|module',
  Function: 'functions|serverless',
  Worker: 'workers|processor|consumer',
  'Scheduled job': 'cron|scheduler|job|jobs|timer',
  'AI model': 'ai|ml|llm|model|gpt|chatgpt',
  Database: 'db|sql|databases|table',
  Cache: 'memcached',
  'Object storage': 'bucket|blob|storage|r2',
  'File storage': 'files|images|uploads|media',
  'Data warehouse': 'warehouse|data lake',
  'Search index': 'search',
  Document: 'documents|report|reports|pdf|invoice',
  Queue: 'queues|message queue',
  'Event stream': 'events|event bus|bus|stream|topic|broker',
  Notification: 'notifications|push|alerts|sms',
  Email: 'mail|emails|smtp|mailer',
  Chat: 'messages|slack',
  Login: 'auth|authentication|oauth|identity|sso|signup|sign in|sign up',
  Firewall: 'waf|security',
  Secrets: 'vault|keys',
  Logs: 'log|logging|audit log',
  Metrics: 'monitoring|analytics|dashboard|dashboards|statistics',
  Payments: 'payment|billing|checkout',
  PostgreSQL: 'postgres',
  MongoDB: 'mongo',
  'Node.js': 'node|nodejs|express',
  'Next.js': 'nextjs',
  'Vue.js': 'vue',
  'Spring Boot': 'spring|java',
  'Apache Kafka': 'kafka',
  Kubernetes: 'k8s',
  'Google Cloud': 'gcp',
  'Pub/Sub': 'pubsub',
  'Route 53': 'route53',
  DynamoDB: 'dynamo',
  'Cosmos DB': 'cosmosdb|cosmos',
  'Entra ID': 'entra|azure ad',
  'Azure VM': 'azure vms',
  '.NET': 'dotnet',
  'Ruby on Rails': 'rails|ruby',
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const matchers = labels.map((label) => {
  // These are also ordinary words, so they have to be written as names.
  const exact = ['Go', 'Rust', 'Swift', 'Helm'].includes(label)
  const words = [escape(exact ? label : label.toLowerCase()), ...(WORDS[label] ? [WORDS[label]] : [])].join('|')
  return { label, exact, pattern: new RegExp(`(?<![\\w.])(?:${words})(?![\\w])`, 'g') }
})

/** The icon that fits a name best. Technologies win, then the last word: a "user service" is a service. */
export function guessIcon(name: string) {
  let best = { label: 'Service', rank: -1 }
  for (const { label, exact, pattern } of matchers) {
    for (const match of (exact ? name : name.toLowerCase()).matchAll(pattern)) {
      const rank = (technologies.has(label) ? 1e6 : 0) + (match.index + match[0].length) * 1000 + match[0].length
      if (rank > best.rank) best = { label, rank }
    }
  }
  return best.label
}

const ARROW = /\s*(<-\.+->|<-+>|<=+>|↔|←|<-+(?!-)|-\.+->|\.{2,}>|-+>|=+>|→|⇒)\s*(?:\|([^|]*)\|\s*)?/

/** Lines that some tools add around a diagram, and that say nothing about it. */
const SKIP = /^(#|\/\/|%%|```|subgraph\b|end$|style\s|classDef\s|class\s|click\s|linkStyle\s|direction\s|@startuml|@enduml)/

export function readOutline(text: string): Outline {
  const boxes = new Map<string, Outline['boxes'][number]>()
  const arrows: Outline['arrows'] = []
  let down: boolean | undefined
  // The format of Mermaid, which AI assistants like to use: "a[API] --> b[(Database)]".
  let mermaid = false

  const box = (raw: string) => {
    const written = raw.replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim()
    let key = written
    let label: string | undefined = written
    let icon: string | undefined
    const shape = mermaid ? /^([\w-]+)\s*[[({>]+\s*"?(.*?)"?\s*[\])}]+(?::::\w+)?$/.exec(written) : null
    const named = mermaid ? null : /^(.*\S)\s*\[([^\]]+)\]$/.exec(written)
    if (shape) [, key, label] = shape
    else if (named) {
      key = label = named[1]
      icon = labels.find((l) => l.toLowerCase() === named[2].trim().toLowerCase()) ?? guessIcon(named[2])
    } else if (mermaid) label = undefined
    const id = key.toLowerCase()
    if (!id) return
    const known = boxes.get(id)
    if (!known) {
      if (boxes.size >= MAX_BOXES) throw new Error(`That's more than ${MAX_BOXES} boxes. Split it into several diagrams.`)
      const name = (label || key).slice(0, 60)
      boxes.set(id, { id, label: name, icon: icon ?? guessIcon(name) })
    } else {
      if (shape && label) Object.assign(known, { label: label.slice(0, 60), icon: guessIcon(label) })
      if (icon) known.icon = icon
    }
    return id
  }

  const connect = (from: string, to: string, options: { label?: string; both?: boolean; dashed?: boolean }) => {
    if (from === to) return
    const same = arrows.find((a) => a.from === from && a.to === to)
    const back = arrows.find((a) => a.from === to && a.to === from)
    const known = same ?? back
    if (!known) {
      arrows.push({ from, to, ...options })
      return
    }
    // Two arrows between the same boxes would lie on top of each other.
    if (back || options.both) known.both = true
    if (options.label && known.label !== options.label) known.label = known.label ? `${known.label} / ${options.label}` : options.label
  }

  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim().replace(/;$/, '')
    const header = /^(?:graph|flowchart)(?:\s+(TB|TD|BT|LR|RL))?$/i.exec(line)
    if (header) {
      mermaid = true
      if (header[1]) down = /^(TB|TD|BT)$/i.test(header[1])
      continue
    }
    if (!line || SKIP.test(line)) continue
    line = line.replace(/^(?:[-*•]|\d+[.)])\s+/, '')
    // "a -- text --> b" says the same as "a -->|text| b".
    if (mermaid) line = line.replace(/\s--\s+([^->|]+?)\s+--+>/g, ' -->|$1|')

    // The arrows and their labels end up between the names.
    const parts = line.split(ARROW)
    let after: string | undefined
    if (parts.length > 1) {
      const end = /^(.*?):\s+(.+)$/.exec(parts.at(-1)!)
      if (end) [, parts[parts.length - 1], after] = end
    }
    const names = (part: string) => part.split(mermaid ? '&' : ',').flatMap((name) => box(name) ?? [])
    let left = names(parts[0])
    for (let i = 1; i < parts.length; i += 3) {
      const [arrow, inside] = [parts[i], parts[i + 1]]
      const right = names(parts[i + 2])
      const label = (inside?.replace(/^"|"$/g, '').trim() || (i + 3 >= parts.length ? after?.trim() : undefined))?.slice(0, 60)
      const both = /^(<.*>|↔)$/.test(arrow)
      const backwards = !both && /^[<←]/.test(arrow)
      const options = { ...(label && { label }), ...(both && { both }), ...(arrow.includes('.') && { dashed: true }) }
      for (const a of left) for (const b of right) connect(backwards ? b : a, backwards ? a : b, options)
      left = right
    }
  }
  return { boxes: [...boxes.values()], arrows, down }
}
