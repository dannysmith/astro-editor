import { describe, it, expect } from 'vitest'
import {
  findUrlsInText,
  isValidUrl,
  isImageUrl,
  findImageUrlsAndPathsInText,
} from './detection'

/** Where each of `urls` is in `text`, as the finders report it */
const found = (text: string, urls: string[]) =>
  urls.map(url => ({
    url,
    from: text.indexOf(url),
    to: text.indexOf(url) + url.length,
  }))

describe('isValidUrl', () => {
  it.each([
    ['https://example.com', true],
    ['http://example.com/path?query=1#anchor', true],
    ['  https://example.com\n', true],
    ['https://example.com with spaces', false],
    ['example.com', false],
    ['ftp://example.com', false],
    ['mailto:user@example.com', false],
    ['', false],
  ])('%j: %s', (text, expected) => {
    expect(isValidUrl(text)).toBe(expected)
  })
})

describe('findUrlsInText', () => {
  it.each([
    [
      'Visit https://example.com and https://github.com',
      ['https://example.com', 'https://github.com'],
    ],
    [
      'Check [Google](https://google.com) and ![logo](https://github.com/logo.png) plus https://example.com',
      [
        'https://google.com',
        'https://github.com/logo.png',
        'https://example.com',
      ],
    ],
    ['Visit [](https://example.com) for info', ['https://example.com']],
    [
      'Image ![](https://example.com/img.jpg) here',
      ['https://example.com/img.jpg'],
    ],
    ['Local file [link](file:///path/to/file) here', []],
    ['Just plain text without any links', []],
  ])('finds the URLs in %j', (text, urls) => {
    expect(findUrlsInText(text)).toEqual(found(text, urls))
  })

  // As GitHub autolinks them
  it.each([
    ['Search https://a.com/q=test(1) now', 'https://a.com/q=test(1)'],
    [
      'See https://en.wikipedia.org/wiki/Mercury_(planet).',
      'https://en.wikipedia.org/wiki/Mercury_(planet)',
    ],
    ['Visit https://a.com, it is great!', 'https://a.com'],
    ['Is it https://a.com/x?', 'https://a.com/x'],
    ['It is https://a.com/x.', 'https://a.com/x'],
    ['(see https://a.com/x)', 'https://a.com/x'],
    ['"https://a.com/x"', 'https://a.com/x'],
    ['<a href="https://a.com/x">', 'https://a.com/x'],
    ['Read https://a.com/x?y=1&z=2 today', 'https://a.com/x?y=1&z=2'],
  ])('finds the URL in %j', (text, url) => {
    expect(findUrlsInText(text)).toEqual(found(text, [url]))
  })

  it.each([
    ['[a](https://a.com/f(1))', 'https://a.com/f(1)'],
    ['[a](https://a.com/x "A title")', 'https://a.com/x'],
    ['[a](https://a.com/x).', 'https://a.com/x'],
  ])('finds the destination of %j', (text, url) => {
    expect(findUrlsInText(text)).toEqual(found(text, [url]))
  })
})

describe('isImageUrl', () => {
  it.each([
    ['https://example.com/image.png', true],
    ['https://example.com/Image.WebP', true],
    ['../images/photo.jpg', true],
    ['https://example.com/image.png?size=large', true],
    ['https://example.com/api?file=image.png', false],
    ['https://example.com/document.pdf', false],
    ['https://example.com/no-extension', false],
  ])('%j: %s', (url, expected) => {
    expect(isImageUrl(url)).toBe(expected)
  })
})

describe('findImageUrlsAndPathsInText', () => {
  it.each([
    [
      'Check out https://example.com/screenshot.png here',
      ['https://example.com/screenshot.png'],
    ],
    [
      'Local: ./images/photo.jpg and ../assets/icon.png',
      ['./images/photo.jpg', '../assets/icon.png'],
    ],
    ['Absolute path: /src/assets/hero.webp', ['/src/assets/hero.webp']],
    [
      'Check out ![screenshot](https://example.com/image.png) here',
      ['https://example.com/image.png'],
    ],
    [
      '<img src="/src/assets/photo.jpg" alt="Photo" />',
      ['/src/assets/photo.jpg'],
    ],
    ['<Image path="./local.png" />', ['./local.png']],
    [
      'Image: ./Photo.PNG and /assets/Icon.JPG',
      ['./Photo.PNG', '/assets/Icon.JPG'],
    ],
    [
      'CDN: https://cdn.com/image.png?size=large&quality=high',
      ['https://cdn.com/image.png?size=large&quality=high'],
    ],
    ['Visit https://example.com/page and /about/page', []],
  ])('finds the images in %j', (text, urls) => {
    expect(findImageUrlsAndPathsInText(text)).toEqual(found(text, urls))
  })
})

it('counts positions from the offset of the line', () => {
  expect(findUrlsInText('Visit https://example.com', 100)).toEqual([
    { url: 'https://example.com', from: 106, to: 125 },
  ])
  expect(findImageUrlsAndPathsInText('Image: ./test.png', 100)).toEqual([
    { url: './test.png', from: 107, to: 117 },
  ])
})
