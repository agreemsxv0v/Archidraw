import {
  Activity, Archive, Bell, Boxes, BrainCircuit, ChartColumn, Clock, Cloud, Container, Cpu, CreditCard, Database, DatabaseZap,
  FileText, Folder, Globe, HardDrive, KeyRound, Laptop, Layers, ListOrdered, Lock, LockKeyhole, Mail, MessageSquare, Monitor,
  Network, Orbit, Radio, Router, ScrollText, Search, Server, ShieldCheck, Smartphone, Split, User, Users, Warehouse, Waypoints,
  Webhook, Workflow, Zap, type LucideIcon,
} from 'lucide-react'
import {
  siAndroid, siAngular, siApachekafka, siApple, siCloudflare, siDjango, siDocker, siElasticsearch, siFastapi,
  siFirebase, siFlutter, siGithub, siGitlab, siGo, siGooglecloud, siGrafana, siGraphql, siJenkins, siKubernetes,
  siLinux, siMongodb, siMysql, siNextdotjs, siNginx, siNodedotjs, siPostgresql, siPrometheus, siPython, siRabbitmq,
  siReact, siRedis, siAnsible, siAuth0, siClaude, siClickhouse, siDatadog, siDotnet, siGithubactions, siHelm, siHuggingface,
  siIstio, siKeycloak, siKotlin, siLaravel, siMariadb, siMinio, siMqtt, siNeon, siNestjs, siNetlify, siOllama, siPaypal, siPhp,
  siRazorpay, siRubyonrails, siRust, siSentry, siShopify, siSnowflake, siSvelte, siSwift, siTraefikproxy, siWhatsapp, siSpringboot, siSqlite, siStripe, siSupabase, siTerraform, siTypescript, siVercel, siVuedotjs,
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
      siSvelte, siNestjs, siLaravel, siPhp, siRubyonrails, siDotnet, siRust, siKotlin, siSwift, siMariadb, siClickhouse, siSnowflake,
      siNeon, siMinio, siMqtt, siTraefikproxy, siIstio, siHelm, siAnsible, siGithubactions, siDatadog, siSentry, siKeycloak, siAuth0,
      siNetlify, siShopify, siPaypal, siRazorpay, siWhatsapp, siClaude, siHuggingface, siOllama,
    ),
  },
  // Our own pictures: Amazon and Microsoft don't say that apps may pass on their icon files.
  {
    title: 'AWS',
    items: [
      ...group('#c2540a', { EC2: Server, Lambda: Zap, ECS: Container, EKS: Boxes, Fargate: Cpu, 'Step Functions': Workflow }),
      ...group('#0b7a5b', { S3: Archive, EFS: Folder }),
      ...group('#1f4fd8', { RDS: Database, Aurora: Database, DynamoDB: Database, ElastiCache: DatabaseZap, Redshift: Warehouse }),
      ...group('#7a3fd1', { CloudFront: Globe, 'Route 53': Router, 'Amazon API Gateway': Waypoints, ELB: Split, VPC: Network }),
      ...group('#b3247a', { SQS: ListOrdered, SNS: Bell, SES: Mail, EventBridge: Radio, Kinesis: Layers, CloudWatch: ChartColumn }),
      ...group('#b3261e', { Cognito: KeyRound, IAM: Users, 'AWS WAF': ShieldCheck, 'AWS KMS': LockKeyhole }),
      ...group('#0b7a5b', { Bedrock: BrainCircuit }),
    ],
  },
  {
    title: 'Azure',
    items: [
      ...group('#1f4fd8', {
        'Azure VM': Server, 'Azure App Service': Monitor, 'Azure Functions': Zap, 'Azure Container Apps': Container, AKS: Boxes,
        'Azure Front Door': Globe, 'API Management': Waypoints, 'Azure Load Balancer': Split, 'Azure Virtual Network': Network,
      }),
      ...group('#0b7a5b', {
        'Blob Storage': Archive, 'Azure SQL': Database, 'Cosmos DB': Orbit, 'Azure Cache': DatabaseZap, 'Azure Synapse': Warehouse,
      }),
      ...group('#7a3fd1', {
        'Azure Service Bus': ListOrdered, 'Event Hubs': Layers, 'Event Grid': Radio, 'Azure Monitor': Activity, 'Azure OpenAI': BrainCircuit,
      }),
      ...group('#b3261e', { 'Entra ID': KeyRound, 'Key Vault': LockKeyhole }),
    ],
  },
  {
    title: 'Google Cloud',
    items: [
      ...group('#1f4fd8', {
        'Compute Engine': Server, 'Cloud Run': Container, 'Cloud Functions': Zap, GKE: Boxes, 'Cloud Storage': Archive,
        'Cloud SQL': Database, Firestore: FileText, Spanner: Database, Memorystore: DatabaseZap, BigQuery: Warehouse,
        'Pub/Sub': Radio, Dataflow: Workflow, 'Cloud Load Balancing': Split, 'Cloud CDN': Globe, 'Vertex AI': BrainCircuit,
        'Secret Manager': LockKeyhole, 'Cloud Logging': ScrollText,
      }),
    ],
  },
]
