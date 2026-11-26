import { describe, expect, it } from 'vitest'

import { formatDuration, hostnameOf, parseTags } from './format'

describe('formatDuration', () => {
  it('shows minutes and seconds', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(75)).toBe('1:15')
    expect(formatDuration(59.6)).toBe('1:00')
  })

  it('adds hours when needed', () => {
    expect(formatDuration(3723)).toBe('1:02:03')
  })
})

describe('hostnameOf', () => {
  it('drops the scheme, path and www', () => {
    expect(hostnameOf('https://www.youtube.com/watch?v=abc')).toBe('youtube.com')
    expect(hostnameOf('https://areena.yle.fi/1-234')).toBe('areena.yle.fi')
  })

  it('returns the input when it is not a URL', () => {
    expect(hostnameOf('not a url')).toBe('not a url')
  })
})

describe('parseTags', () => {
  it('splits on commas, trims, lowercases and removes duplicates', () => {
    expect(parseTags('arki, Puhekieli ,, yle, ARKI')).toEqual(['arki', 'puhekieli', 'yle'])
    expect(parseTags('  ')).toEqual([])
  })
})
