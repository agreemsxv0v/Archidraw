import { expect, test } from 'vitest'
import { cleaned, describe } from './report'

const SITE = 'https://archidraw.test'
const make = (message: string, stack = `at draw (${SITE}/assets/Editor-abc.js:1:200)`, name = 'TypeError') =>
  Object.assign(new Error(message), { name, stack: `${name}: ${message}\n    ${stack}` })

test('says what and where', () =>
  expect(describe(make('x is undefined'), SITE)).toEqual({ message: 'TypeError: x is undefined', details: '    at draw (/assets/Editor-abc.js:1:200)' }))
test('leaves out private things', () => {
  expect(cleaned(`${SITE}/?project=5f63c628-102c-4bd6-bf5e-59296829fcca#share=secret`)).toBe('/')
  expect(cleaned('at (https://a.b/x.js?project=1:20:3)')).not.toContain('project')
  expect(cleaned('Unexpected token in "my private drawing" for ann@example.com')).toBe('Unexpected token in "…" for (email)')
  expect(cleaned('page 5f63c628-102c-4bd6-bf5e-59296829fcca')).toBe('page (id)')
  expect(cleaned('data:image/png;base64,AAAA')).toBe('(file)')
  const { message, details } = describe(make('Bad "secret name"'), SITE)!
  expect(message + details).not.toContain('secret name')
})
test('ignores what is not our mistake', () => {
  expect(describe(make('Failed to fetch'), SITE)).toBeUndefined()
  expect(describe(make('The user aborted a request.', undefined, 'AbortError'), SITE)).toBeUndefined()
  expect(describe(make('x is undefined', 'at chrome-extension://abc/x.js:1:1'), SITE)).toBeUndefined()
  expect(describe('text', SITE)).toBeUndefined()
})
