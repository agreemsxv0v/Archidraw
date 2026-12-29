import { expect, test } from 'vitest'
import { COMPONENTS } from './icons'
import { guessIcon, readOutline, WORDS } from './outline'

const read = (text: string) => {
  const { boxes, arrows } = readOutline(text)
  const name = (id: string) => boxes.find((b) => b.id === id)!.label
  return [
    boxes.map((b) => b.label).join(','),
    arrows.map((a) => `${name(a.from)}${a.both ? '<' : ''}${a.dashed ? '.' : '-'}>${name(a.to)}${a.label ? `:${a.label}` : ''}`).join(' '),
  ]
}

test('simple lines', () => expect(read('Web app -> API\nAPI -> Database')).toEqual(['Web app,API,Database', 'Web app->API API->Database']))
test('chains and lists', () => {
  expect(read('A -> B -> C')).toEqual(['A,B,C', 'A->B B->C'])
  expect(read('A, B -> C, D')).toEqual(['A,B,C,D', 'A->C A->D B->C B->D'])
})
test('names match whatever their case and spaces', () => expect(read('My  api -> DB\nmy API -> Cache')[0]).toBe('My api,DB,Cache'))
test('labels', () => {
  expect(read('A -> B: sends order')[1]).toBe('A->B:sends order')
  expect(read('A -->|yes| B')[1]).toBe('A->B:yes')
  expect(read('A -> http://b.c/d')[0]).toBe('A,http://b.c/d')
})
test('kinds of arrow', () => {
  expect(read('A <-> B')[1]).toBe('A<->B')
  expect(read('A <- B')[1]).toBe('B->A')
  expect(read('A ..> B')[1]).toBe('A.>B')
  expect(read('A => B → C')[1]).toBe('A->B B->C')
  expect(read('e-mail -> front-end')[0]).toBe('e-mail,front-end')
})
test('arrows both ways become one', () => expect(read('A -> B\nB -> A')[1]).toBe('A<->B'))
test('an arrow to itself is left out', () => expect(read('A -> A')).toEqual(['A', '']))
test('single boxes, bullets and comments', () => expect(read('# note\n- A -> B\n1. C\n\n')).toEqual(['A,B,C', 'A->B']))
test('half written lines', () => {
  expect(read('A ->')).toEqual(['A', ''])
  expect(read('-> B')).toEqual(['B', ''])
  expect(read('')).toEqual(['', ''])
})
test('Mermaid', () => {
  const text = '```mermaid\ngraph TD\n  a[Web app] --> b(API)\n  b -- reads --> c[(Orders DB)]\n  b -.-> d{"Cache?"}\n  style a fill:#fff\n```'
  expect(read(text)).toEqual(['Web app,API,Orders DB,Cache?', 'Web app->API API->Orders DB:reads API.>Cache?'])
  expect(readOutline(text).down).toBe(true)
})
test('icons', () => {
  const pairs = {
    'User service': 'Service', 'Orders DB': 'Database', 'Mobile app': 'Mobile app', 'Redis cache': 'Redis', Postgres: 'PostgreSQL',
    'Load balancer': 'Load balancer', 'S3 bucket': 'S3', 'Image bucket': 'Object storage', 'lambda function': 'Lambda', 'App service': 'Service', 'Email via SES': 'SES', 'go to shop': 'Service', 'Go worker': 'Go', 'Login page': 'Login',
    Something: 'Service', 'Node.js API': 'Node.js', Users: 'Users',
  }
  for (const [name, icon] of Object.entries(pairs)) expect(guessIcon(name), name).toBe(icon)
  expect(readOutline('Shop [database]').boxes).toEqual([{ id: 'shop', label: 'Shop', icon: 'Database' }])
})
test('too many boxes are refused', () => expect(() => readOutline(Array.from({ length: 151 }, (_, i) => `n${i}`).join('\n'))).toThrow('150'))
test('the word list only names icons we have', () => {
  const labels = COMPONENTS.flatMap((g) => g.items.map((c) => c.label))
  expect(Object.keys(WORDS).filter((label) => !labels.includes(label))).toEqual([])
})
