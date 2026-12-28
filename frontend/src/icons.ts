import {
  Archive, Bell, Boxes, BrainCircuit, ChartColumn, Clock, Cloud, Container, Cpu, CreditCard, Database, DatabaseZap,
  FileText, Folder, Globe, HardDrive, KeyRound, Laptop, Layers, ListOrdered, Lock, Mail, MessageSquare, Monitor,
  Network, Router, ScrollText, Search, Server, ShieldCheck, Smartphone, Split, User, Users, Warehouse, Waypoints,
  Webhook, Workflow, Zap, type LucideIcon,
} from 'lucide-react'
import {
  siAndroid, siAngular, siApachekafka, siApple, siCloudflare, siDjango, siDocker, siElasticsearch, siFastapi,
  siFirebase, siFlutter, siGithub, siGitlab, siGo, siGooglecloud, siGrafana, siGraphql, siJenkins, siKubernetes,
  siLinux, siMongodb, siMysql, siNextdotjs, siNginx, siNodedotjs, siPostgresql, siPrometheus, siPython, siRabbitmq,
  siReact, siRedis, siSpringboot, siSqlite, siStripe, siSupabase, siTerraform, siTypescript, siVercel, siVuedotjs,
  type SimpleIcon,
} from 'simple-icons'

export type Component = { label: string; color: string; icon: LucideIcon | SimpleIcon }

const group = (color: string, icons: Record<string, LucideIcon>): Component[] =>
  Object.entries(icons).map(([label, icon]) => ({ label, color, icon }))

const brands = (...icons: SimpleIcon[]): Component[] =>
  icons.map((icon) => ({ label: icon.title, color: `#${icon.hex}`, icon }))

export const COMPONENTS: { title: string; items: Component[] }[] = [
  {
    title: 'Clients',
    items: group('#1f4fd8', {
      User, Users, Browser: Globe, 'Mobile app': Smartphone, 'Web app': Monitor, Laptop,
    }),
  },
  {
    title: 'Network',
    items: group('#7a3fd1', {
      Cloud, 'Load balancer': Split, 'API gateway': Waypoints, CDN: Network, DNS: Router, Webhook,
    }),
  },
  {
    title: 'Compute',
    items: group('#c2540a', {
      Server, Service: Boxes, Function: Zap, Container, Worker: Cpu, 'Scheduled job': Clock, Workflow, 'AI model': BrainCircuit,
    }),
  },
  {
    title: 'Data',
    items: group('#0b7a5b', {
      Database, Cache: DatabaseZap, 'Object storage': Archive, 'File storage': Folder, Disk: HardDrive,
      'Data warehouse': Warehouse, 'Search index': Search, Document: FileText,
    }),
  },
  {
    title: 'Messaging',
    items: group('#b3247a', {
      Queue: ListOrdered, 'Event stream': Layers, Notification: Bell, Email: Mail, Chat: MessageSquare,
    }),
  },
  {
    title: 'Security and operations',
    items: group('#46536b', {
      Login: KeyRound, Firewall: ShieldCheck, Secrets: Lock, Logs: ScrollText, Metrics: ChartColumn, Payments: CreditCard,
    }),
  },
  {
    title: 'Technologies',
    items: brands(
      siReact, siNextdotjs, siVuedotjs, siAngular, siTypescript, siFlutter, siAndroid, siApple, siNodedotjs, siPython,
      siFastapi, siDjango, siSpringboot, siGo, siGraphql, siPostgresql, siMysql, siMongodb, siRedis, siSqlite,
      siElasticsearch, siApachekafka, siRabbitmq, siNginx, siDocker, siKubernetes, siTerraform, siJenkins, siGithub,
      siGitlab, siPrometheus, siGrafana, siLinux, siCloudflare, siGooglecloud, siVercel, siFirebase, siSupabase, siStripe,
    ),
  },
]
