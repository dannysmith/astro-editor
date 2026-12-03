import { describe, it, expect } from 'vitest'
import {
  setNestedValue,
  getNestedValue,
  deleteNestedValue,
} from './object-utils'

describe('setNestedValue', () => {
  it.each([
    ['a top-level key', { name: 'Alice' }, 'name', 'Bob', { name: 'Bob' }],
    [
      'a key beside existing ones',
      { author: { name: 'Alice' } },
      'author.email',
      'a@example.com',
      { author: { name: 'Alice', email: 'a@example.com' } },
    ],
    [
      'a path that doesn’t exist yet',
      {},
      'a.b.c',
      'deep',
      { a: { b: { c: 'deep' } } },
    ],
    [
      'a path through a value that isn’t an object',
      { author: 'Alice' },
      'author.name',
      'Bob',
      { author: { name: 'Bob' } },
    ],
  ])('sets %s', (_, obj, path, value, expected) => {
    expect(setNestedValue(obj, path, value)).toEqual(expected)
  })

  it('returns new objects along the path and leaves the original alone', () => {
    const author = { name: 'Alice' }
    const obj = { author, title: 'Post' }

    const result = setNestedValue(obj, 'author.email', 'a@example.com')

    expect(obj).toEqual({ author: { name: 'Alice' }, title: 'Post' })
    expect(obj.author).toBe(author)
    expect(result).not.toBe(obj)
    expect(result.author).not.toBe(author)
  })
})

describe('getNestedValue', () => {
  const obj = { title: 'Post', author: { name: 'Alice' }, cover: null }

  it.each([
    ['title', 'Post'],
    ['author.name', 'Alice'],
    ['author.email', undefined],
    ['missing.name', undefined],
    ['cover.src', undefined],
    ['title.length', undefined],
  ])('reads %s as %o', (path, expected) => {
    expect(getNestedValue(obj, path)).toBe(expected)
  })
})

describe('deleteNestedValue', () => {
  it.each([
    ['a top-level key', { name: 'Alice', age: 30 }, 'age', { name: 'Alice' }],
    [
      'a nested key, keeping its siblings',
      { author: { name: 'Alice', email: 'a@example.com' } },
      'author.email',
      { author: { name: 'Alice' } },
    ],
    [
      'a top-level key that isn’t there',
      { name: 'Alice' },
      'age',
      { name: 'Alice' },
    ],
    [
      'a path that doesn’t exist',
      { author: { name: 'Alice' } },
      'user.email',
      { author: { name: 'Alice' } },
    ],
    [
      'a path through a value that isn’t an object',
      { author: 'Alice' },
      'author.email',
      { author: 'Alice' },
    ],
    [
      'the last key of nested objects, and the objects it empties',
      { a: { b: { c: 'deep' } }, title: 'Post' },
      'a.b.c',
      { title: 'Post' },
    ],
    [
      'empty parents only up to one that holds something else',
      { a: { b: { c: 'deep' }, keep: 'me' } },
      'a.b.c',
      { a: { keep: 'me' } },
    ],
  ])('deletes %s', (_, obj, path, expected) => {
    expect(deleteNestedValue(obj, path)).toEqual(expected)
  })

  it('returns new objects along the path and leaves the original alone', () => {
    const author = { name: 'Alice', email: 'a@example.com' }
    const obj = { author }

    const result = deleteNestedValue(obj, 'author.email')

    expect(obj.author).toBe(author)
    expect(author).toEqual({ name: 'Alice', email: 'a@example.com' })
    expect(result.author).not.toBe(author)
  })
})

describe.each([
  [
    'setNestedValue',
    (path: string) => setNestedValue({ user: {} }, path, 'evil'),
  ],
  [
    'deleteNestedValue',
    (path: string) => deleteNestedValue({ user: {} }, path),
  ],
])('%s', (_, change) => {
  it.each([
    ['__proto__', '__proto__'],
    ['constructor', 'constructor'],
    ['prototype', 'prototype'],
    ['user.constructor.admin', 'constructor'],
    ['user.__proto__', '__proto__'],
  ])('refuses the path %s', (path, key) => {
    expect(() => change(path)).toThrow(
      `Unsafe key "${key}" in path "${path}", prototype pollution prevented.`
    )
  })
})
