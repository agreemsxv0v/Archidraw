import { expect, test } from 'vitest'
import type { RemoteProject } from './api'
import type { Project, SyncEntry } from './db'
import { cloudName, planMerge } from './merge'

const pages = (ids: string) => [...ids].map((id) => ({ id, name: id }))
const here = (ids: string, name = 'P'): Project => ({ id: 'p', name, createdAt: 0, updatedAt: 0, pages: pages(ids) })
/** Both sides last agreed on `ids`, all at version 1. */
const agreed = (ids: string, dirty = ''): SyncEntry => ({
  id: 'p', userId: 'u', version: 1, base: { name: 'P', pages: pages(ids) },
  pageVersions: Object.fromEntries([...ids].map((id) => [id, 1])),
  dirtyPages: Object.fromEntries([...dirty].map((id) => [id, 't'])), files: [],
})
const cloud = (ids: string, version = 1, newer = '', name = 'P'): RemoteProject => ({
  id: 'p', name, version, created_at: '', updated_at: '',
  pages: pages(ids).map((p) => ({ ...p, version: newer.includes(p.id) ? 2 : 1 })),
})
const plan = (...args: Parameters<typeof planMerge>) => {
  const { name, pages, fetch } = planMerge(...args)
  return [pages.map((p) => p.id).join(''), fetch.join(''), name]
}

test('nothing changed', () => expect(plan(here('abc'), agreed('abc'), cloud('abc'))).toEqual(['abc', '', 'P']))
test('new to this browser', () => {
  const empty = { ...agreed(''), version: 0, base: { name: '', pages: [] } }
  expect(plan(undefined, empty, cloud('ab'))).toEqual(['ab', 'ab', 'P'])
})
test('a drawing changed in the cloud', () => expect(plan(here('ab'), agreed('ab'), cloud('ab', 1, 'b'))).toEqual(['ab', 'b', 'P']))
test('page added in the cloud', () => expect(plan(here('ab'), agreed('ab'), cloud('axb', 2))).toEqual(['axb', 'x', 'P']))
test('pages added on both sides keep their place', () =>
  expect(plan(here('ayb'), agreed('ab', 'y'), cloud('abx', 2))).toEqual(['aybx', 'x', 'P']))
test('page added first here', () => expect(plan(here('ya'), agreed('a', 'y'), cloud('ax', 2))).toEqual(['yax', 'x', 'P']))
test('page deleted in the cloud', () => expect(plan(here('ab'), agreed('ab'), cloud('a', 2))).toEqual(['a', '', 'P']))
test('page deleted in the cloud but changed here is kept', () =>
  expect(plan(here('ab'), agreed('ab', 'b'), cloud('a', 2))).toEqual(['ab', '', 'P']))
test('page deleted here', () => expect(plan(here('a'), agreed('ab'), cloud('abx', 2))).toEqual(['ax', 'x', 'P']))
test('page deleted here but changed in the cloud comes back', () =>
  expect(plan(here('a'), agreed('ab'), cloud('ab', 1, 'b'))).toEqual(['ab', 'b', 'P']))
test('order changed here stands if the cloud list did not change', () =>
  expect(plan(here('ba'), agreed('ab'), cloud('ab', 1, 'a'))).toEqual(['ba', 'a', 'P']))
test('never ends up without pages', () => expect(plan(here('a'), agreed('ab'), cloud('b', 2))).toEqual(['b', 'b', 'P']))
test('names', () => {
  expect(plan(here('a', 'Mine'), agreed('a'), cloud('a', 2, '', 'P'))[2]).toBe('Mine')
  expect(plan(here('a'), agreed('a'), cloud('a', 2, '', 'Theirs'))[2]).toBe('Theirs')
  expect(plan(here('a', 'Mine'), agreed('a'), cloud('a', 2, '', 'Theirs'))[2]).toBe('Mine')
})
test('folders', () => {
  const folder = (mine: string, base: string, there?: string) =>
    planMerge({ ...here('a'), folder: mine }, { ...agreed('a'), base: { name: 'P', folder: base, pages: pages('a') } }, { ...cloud('a', 2), folder: there }).folder
  expect(folder('Mine', '', '')).toBe('Mine')
  expect(folder('', '', 'Theirs')).toBe('Theirs')
  expect(folder('Mine', 'Old', 'Theirs')).toBe('Mine')
  expect(folder('', 'Old', 'Old')).toBeUndefined()
  expect(folder('Old', 'Old', '')).toBeUndefined()
  expect(folder('Old', 'Old', undefined)).toBe('Old')
})
test('names the server would refuse are tidied', () => {
  expect(cloudName(' \0 ')).toBe('Untitled')
  expect([...cloudName('🎨'.repeat(200))]).toHaveLength(120)
})
