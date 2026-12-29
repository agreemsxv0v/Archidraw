// Ready-made pages.
import type { NewPage } from './db'
import { onPhone } from './motion'
import { loadLabelFont, makeThumb } from './scene'
import { BLUE, GREEN, ORANGE, Sheet } from './sheet'

const TEMPLATES: { name: string; about: string; draw: (sheet: Sheet) => Sheet }[] = [
  {
    name: 'Web app',
    about: 'Browser, API, database and cache',
    draw: (s) =>
      s.node('browser', 'Browser', 0, 0).node('cdn', 'CDN', 0, 220).node('lb', 'Load balancer', 270, 0)
        .node('api', 'Server', 540, 0, 'API server').node('worker', 'Worker', 540, 220)
        .node('db', 'Database', 810, 0).node('cache', 'Cache', 810, -200).node('files', 'File storage', 810, 220)
        .arrow('browser', 'lb').arrow('browser', 'cdn', { dashed: true }).arrow('lb', 'api')
        .arrow('api', 'db', { both: true }).arrow('api', 'cache', { both: true }).arrow('api', 'worker', { dashed: true })
        .arrow('worker', 'files'),
  },
  {
    name: 'Microservices',
    about: 'Gateway, services and their databases',
    draw: (s) =>
      s.node('app', 'Mobile app', 0, -90).node('web', 'Web app', 0, 90).node('gateway', 'API gateway', 270, 0)
        .node('login', 'Login', 270, 200)
        .node('users', 'Service', 560, -200, 'User service').node('orders', 'Service', 560, 0, 'Order service')
        .node('pay', 'Service', 560, 200, 'Payments')
        .node('udb', 'Database', 830, -200, 'Users DB').node('odb', 'Database', 830, 0, 'Orders DB')
        .node('pdb', 'Database', 830, 200, 'Payments DB')
        .arrow('app', 'gateway').arrow('web', 'gateway').arrow('gateway', 'login', { dashed: true })
        .arrow('gateway', 'users').arrow('gateway', 'orders').arrow('gateway', 'pay')
        .arrow('users', 'udb').arrow('orders', 'odb').arrow('pay', 'pdb').arrow('orders', 'pay', { dashed: true }),
  },
  {
    name: 'Data pipeline',
    about: 'Events flowing into a warehouse',
    draw: (s) =>
      s.node('web', 'Web app', 0, -100).node('app', 'Mobile app', 0, 100).node('stream', 'Event stream', 270, 0)
        .node('work', 'Worker', 540, 0, 'Processor').node('lake', 'Object storage', 540, 210, 'Raw data')
        .node('dw', 'Data warehouse', 810, 0).node('bi', 'Metrics', 1080, -100, 'Dashboards').node('ml', 'AI model', 1080, 100)
        .arrow('web', 'stream').arrow('app', 'stream').arrow('stream', 'work').arrow('work', 'lake', { dashed: true })
        .arrow('work', 'dw').arrow('dw', 'bi').arrow('dw', 'ml'),
  },
  {
    name: 'AWS web app',
    about: 'Load balanced servers with a database',
    draw: (s) =>
      s.node('users', 'Users', 0, 0).node('dns', 'Route 53', 0, -200).node('cdn', 'CloudFront', 270, 0).node('s3', 'S3', 270, -200, 'S3 website files')
        .node('lb', 'ELB', 540, 0, 'Load balancer').node('login', 'Cognito', 540, 200)
        .node('ec1', 'EC2', 810, -90, 'EC2 server 1').node('ec2', 'EC2', 810, 90, 'EC2 server 2')
        .node('cache', 'ElastiCache', 1080, -200).node('db', 'RDS', 1080, 0).node('logs', 'CloudWatch', 1080, 200)
        .arrow('users', 'dns', { dashed: true }).arrow('users', 'cdn').arrow('cdn', 's3').arrow('cdn', 'lb').arrow('lb', 'login', { dashed: true })
        .arrow('lb', 'ec1').arrow('lb', 'ec2').arrow('ec1', 'cache').arrow('ec1', 'db').arrow('ec2', 'db').arrow('ec2', 'logs', { dashed: true }),
  },
  {
    name: 'AWS serverless',
    about: 'Functions, a queue and no servers',
    draw: (s) =>
      s.node('app', 'Web app', 0, 0).node('login', 'Cognito', 0, 200).node('api', 'Amazon API Gateway', 270, 0, 'API Gateway')
        .node('fn', 'Lambda', 540, 0, 'Lambda: orders').node('db', 'DynamoDB', 810, -100).node('queue', 'SQS', 810, 100)
        .node('work', 'Lambda', 1080, 100, 'Lambda: worker').node('mail', 'SES', 1350, 0, 'SES email').node('files', 'S3', 1350, 200, 'S3 receipts')
        .arrow('app', 'login', { dashed: true }).arrow('app', 'api').arrow('api', 'fn').arrow('fn', 'db').arrow('fn', 'queue')
        .arrow('queue', 'work').arrow('work', 'mail').arrow('work', 'files'),
  },
  {
    name: 'Azure web app',
    about: 'App Service, SQL and Service Bus',
    draw: (s) =>
      s.node('users', 'Users', 0, 0).node('door', 'Azure Front Door', 270, 0, 'Front Door').node('id', 'Entra ID', 270, 200)
        .node('app', 'Azure App Service', 540, 0, 'App Service').node('vault', 'Key Vault', 540, 200)
        .node('sql', 'Azure SQL', 810, -200).node('blob', 'Blob Storage', 810, 0).node('bus', 'Azure Service Bus', 810, 200, 'Service Bus')
        .node('fn', 'Azure Functions', 1080, 200, 'Functions').node('mon', 'Azure Monitor', 1080, 0, 'Monitor')
        .arrow('users', 'door').arrow('users', 'id', { dashed: true }).arrow('door', 'app').arrow('app', 'vault', { dashed: true })
        .arrow('app', 'sql').arrow('app', 'blob').arrow('app', 'bus').arrow('bus', 'fn').arrow('fn', 'mon', { dashed: true }),
  },
  {
    name: 'Google Cloud app',
    about: 'Cloud Run with analytics',
    draw: (s) =>
      s.node('users', 'Users', 0, 0).node('lb', 'Cloud Load Balancing', 270, 0, 'Load balancer').node('run', 'Cloud Run', 540, 0)
        .node('sql', 'Cloud SQL', 810, -200).node('files', 'Cloud Storage', 810, 0).node('bus', 'Pub/Sub', 810, 200)
        .node('flow', 'Dataflow', 1080, 200).node('bq', 'BigQuery', 1350, 200).node('ai', 'Vertex AI', 1350, 0)
        .arrow('users', 'lb').arrow('lb', 'run').arrow('run', 'sql').arrow('run', 'files').arrow('run', 'bus')
        .arrow('bus', 'flow').arrow('flow', 'bq').arrow('bq', 'ai'),
  },
  {
    name: 'AI assistant',
    about: 'Answers questions from your documents',
    draw: (s) =>
      s.node('user', 'User', 0, 0).node('chat', 'Chat', 270, 0, 'Chat app').node('api', 'Server', 540, 0, 'API server')
        .node('model', 'AI model', 810, -100).node('search', 'Search index', 810, 100, 'Vector search')
        .node('docs', 'Document', 270, 260, 'Documents').node('split', 'Worker', 540, 260, 'Split and embed').node('log', 'Database', 540, -200, 'Chat history')
        .arrow('user', 'chat', { both: true }).arrow('chat', 'api', { both: true }).arrow('api', 'log').arrow('api', 'search', { label: 'finds' })
        .arrow('api', 'model', { label: 'asks' }).arrow('docs', 'split').arrow('split', 'search'),
  },
  {
    name: 'CI/CD pipeline',
    about: 'From a code change to production',
    draw: (s) =>
      s.node('dev', 'User', 0, 0, 'Developer').node('git', 'GitHub', 270, 0).node('ci', 'GitHub Actions', 540, 0, 'Build and test')
        .node('image', 'Docker', 810, 0, 'Container image').node('stage', 'Kubernetes', 1080, 0, 'Staging').node('prod', 'Kubernetes', 1350, 0, 'Production')
        .node('chat', 'Notification', 540, 200, 'Tell the team').node('watch', 'Metrics', 1350, 200, 'Monitoring')
        .arrow('dev', 'git', { label: 'push' }).arrow('git', 'ci').arrow('ci', 'image').arrow('ci', 'chat', { dashed: true })
        .arrow('image', 'stage').arrow('stage', 'prod', { label: 'approve' }).arrow('prod', 'watch'),
  },
  {
    name: 'Flowchart',
    about: 'Steps, a decision and two outcomes',
    draw: (s) =>
      s.shape('start', 'ellipse', 0, 0, 150, 64, 'Start', GREEN, '#d9f0e8')
        .shape('form', 'rectangle', 0, 140, 190, 72, 'Enter details')
        .shape('check', 'diamond', 0, 310, 210, 140, 'Valid?', ORANGE, '#fdeadb')
        .shape('error', 'rectangle', 320, 310, 190, 72, 'Show error')
        .shape('save', 'rectangle', 0, 480, 190, 72, 'Save')
        .shape('end', 'ellipse', 0, 620, 150, 64, 'End', GREEN, '#d9f0e8')
        .arrow('start', 'form').arrow('form', 'check').arrow('check', 'save', { label: 'Yes' })
        .arrow('check', 'error', { label: 'No' }).arrow('error', 'form', { dashed: true }).arrow('save', 'end'),
  },
  {
    name: 'ER diagram',
    about: 'Database tables and relationships',
    draw: (s) =>
      s.table('users', 0, 0, 'users', ['id  PK', 'name', 'email', 'created_at'])
        .table('orders', 380, 0, 'orders', ['id  PK', 'user_id  FK', 'status', 'total'])
        .table('items', 380, 280, 'order_items', ['id  PK', 'order_id  FK', 'product_id  FK', 'quantity'])
        .table('products', 0, 280, 'products', ['id  PK', 'name', 'price', 'stock'])
        .arrow('users', 'orders', { heads: ['crowfoot_one', 'crowfoot_many'] })
        .arrow('orders', 'items', { heads: ['crowfoot_one', 'crowfoot_many'] })
        .arrow('products', 'items', { heads: ['crowfoot_one', 'crowfoot_many'] }),
  },
  {
    name: 'Wireframe',
    about: 'A simple web page layout',
    draw: (s) => {
      const grey = '#56617a'
      s.shape('page', 'rectangle', 400, 280, 800, 560, '', grey)
        .shape('nav', 'rectangle', 400, 32, 800, 64, '', grey, '#e4e9f1').text(24, 20, 'Logo', 18)
        .text(560, 21, 'Home     About     Contact')
        .text(48, 120, 'Main headline', 36).text(48, 176, 'One sentence about what this page is for.')
        .shape('cta', 'rectangle', 128, 248, 160, 48, 'Get started', BLUE, '#dfe7fc')
        .shape('hero', 'rectangle', 610, 200, 300, 200, 'Image', grey, '#e4e9f1')
      for (const [i, x] of [160, 400, 640].entries()) s.shape(`card${i}`, 'rectangle', x, 430, 210, 180, `Card ${i + 1}`, grey)
      return s
    },
  },
]

export type Template = { about: string; page: NewPage }

const built = new Map<boolean, Promise<Template[]>>()

/** Every template with its preview, laid out for this screen. Built once, on first use. */
export function getTemplates(upright = onPhone()) {
  const ready = built.get(upright)
  if (ready) return ready
  const building = (async () => {
    await loadLabelFont()
    return Promise.all(
      TEMPLATES.map(async ({ name, about, draw }) => {
        const page = draw(new Sheet(upright)).page(name)
        return { about, page: { ...page, thumb: await makeThumb(page) } }
      }),
    )
  })()
  built.set(upright, building)
  building.catch(() => built.delete(upright))
  return building
}
