import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeFileEntry } from '@/test/fixtures'
import { commandError, mockCommands } from '@/test/ipc'
import { useEditorStore } from '../../../store/editorStore'
import { toast } from '../../toast'
import {
  isImageFile,
  processDroppedFile,
  processDroppedFiles,
} from './fileProcessing'

describe('isImageFile', () => {
  it.each([
    ['photo.png', true],
    // Converted to JPEG as it's added
    ['IMG_1234.HEIC', true],
    ['my-image.final.v2.png', true],
    ['notes.backup.txt', false],
    ['README', false],
  ])('takes %s as an image: %s', (name, expected) => {
    expect(isImageFile(name)).toBe(expected)
  })
})

describe('processDroppedFile', () => {
  const post = makeFileEntry('blog/post')

  beforeEach(() => {
    useEditorStore.setState({ currentFile: post })
  })

  it('copies the file into the open entry’s assets and links it as an image', async () => {
    const copyFileToAssets = vi.fn(() => ({
      reference: '../../assets/2024-01-15-image.png',
      path: '/site/src/assets/2024-01-15-image.png',
    }))
    mockCommands({ copyFileToAssets })

    const result = await processDroppedFile(
      '/Users/me/image.png',
      '/site',
      'blog'
    )

    // No scan loaded, so the collection's settings are the conventions
    expect(copyFileToAssets).toHaveBeenCalledWith(
      '/Users/me/image.png',
      '/site',
      'blog',
      'src/assets',
      post.path,
      true
    )
    expect(result).toEqual({
      originalPath: '/Users/me/image.png',
      filename: 'image.png',
      isImage: true,
      markdownText: '![image.png](../../assets/2024-01-15-image.png)',
    })
  })

  it('says why a copy failed, and links the original file instead', async () => {
    const error = vi.spyOn(toast, 'error')
    mockCommands({ copyFileToAssets: () => commandError('Disk full') })

    const result = await processDroppedFile(
      '/Users/me/image.png',
      '/site',
      'blog'
    )

    expect(error).toHaveBeenCalledWith("Couldn't add image.png", {
      description: 'Disk full',
    })
    expect(result.markdownText).toBe('![image.png](/Users/me/image.png)')
  })

  it('links the original file when no file is open', async () => {
    const error = vi.spyOn(toast, 'error')
    useEditorStore.setState({ currentFile: null })

    const result = await processDroppedFile(
      '/Users/me/notes.pdf',
      '/site',
      'blog'
    )

    expect(error).toHaveBeenCalledWith("Couldn't add notes.pdf", {
      description: 'No file is currently open',
    })
    expect(result.markdownText).toBe('[notes.pdf](/Users/me/notes.pdf)')
  })
})

describe('processDroppedFiles', () => {
  it('gives each file in order, links to files that failed going to the original', async () => {
    useEditorStore.setState({ currentFile: makeFileEntry('blog/post') })
    mockCommands({
      copyFileToAssets: sourcePath =>
        sourcePath.endsWith('.png')
          ? {
              reference: '../../assets/2024-01-15-image.png',
              path: '/site/src/assets/2024-01-15-image.png',
            }
          : commandError('Disk full'),
    })

    const result = await processDroppedFiles(
      ['/Users/me/image.png', '/Users/me/notes.pdf'],
      '/site',
      'blog'
    )

    expect(result).toEqual([
      {
        originalPath: '/Users/me/image.png',
        filename: 'image.png',
        isImage: true,
        markdownText: '![image.png](../../assets/2024-01-15-image.png)',
      },
      {
        originalPath: '/Users/me/notes.pdf',
        filename: 'notes.pdf',
        isImage: false,
        markdownText: '[notes.pdf](/Users/me/notes.pdf)',
      },
    ])
  })
})
