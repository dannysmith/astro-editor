import { describe, it, expect, vi } from 'vitest'
import {
  extractFilename,
  processFileToAssets,
  savePastedImage,
} from './fileProcessing'
import type { ProcessFileToAssetsOptions } from './types'
import { commandError, mockCommands, type CommandHandlers } from '@/test/ipc'
import { useGitPanelStore } from '../../store/gitPanelStore'

const post = '/site/src/content/blog/post.md'

const options: ProcessFileToAssetsOptions = {
  sourcePath: '/Users/me/Downloads/image.png',
  projectPath: '/site',
  collection: 'blog',
  assetsDirectory: 'src/assets',
  copyStrategy: 'always',
  currentFilePath: post,
  useRelativePaths: true,
}

const copied = {
  reference: '../../assets/2024-01-15-image.png',
  path: '/site/src/assets/2024-01-15-image.png',
}

describe('processFileToAssets', () => {
  it('always copies with the "always" strategy, even a file in the project', async () => {
    const copyFileToAssets = vi.fn(() => copied)
    mockCommands({ copyFileToAssets })

    const result = await processFileToAssets({
      ...options,
      sourcePath: '/site/images/image.png',
    })

    expect(copyFileToAssets).toHaveBeenCalledWith(
      '/site/images/image.png',
      '/site',
      'blog',
      'src/assets',
      post,
      true
    )
    expect(result).toEqual({
      relativePath: '../../assets/2024-01-15-image.png',
      wasCopied: true,
      filename: 'image.png',
    })
  })

  it('copies a file from outside the project', async () => {
    mockCommands({
      isPathInProject: () => false,
      copyFileToAssets: () => copied,
    })

    const result = await processFileToAssets({
      ...options,
      copyStrategy: 'only-if-outside-project',
    })

    expect(result).toEqual({
      relativePath: '../../assets/2024-01-15-image.png',
      wasCopied: true,
      filename: 'image.png',
    })
  })

  it('points at a file already in the project, without copying it or offering it to the Git tab', async () => {
    const getRelativePath = vi.fn(() => '../../../images/existing.png')
    mockCommands({ isPathInProject: () => true, getRelativePath })

    const result = await processFileToAssets({
      ...options,
      sourcePath: '/site/images/existing.png',
      copyStrategy: 'only-if-outside-project',
    })

    expect(getRelativePath).toHaveBeenCalledWith(
      '/site/images/existing.png',
      '/site',
      post,
      true
    )
    expect(result).toEqual({
      relativePath: '../../../images/existing.png',
      wasCopied: false,
      filename: 'existing.png',
    })
    expect(useGitPanelStore.getState().added).toEqual({})
  })

  it('copies a HEIC already in the project, which is converted', async () => {
    mockCommands({
      copyFileToAssets: () => ({
        reference: '../../assets/2024-01-15-img-1234.jpg',
        path: '/site/src/assets/2024-01-15-img-1234.jpg',
      }),
    })

    const result = await processFileToAssets({
      ...options,
      sourcePath: '/site/photos/IMG_1234.HEIC',
      copyStrategy: 'only-if-outside-project',
    })

    expect(result.relativePath).toBe('../../assets/2024-01-15-img-1234.jpg')
  })

  it.each<[string, CommandHandlers]>([
    ['checking the path', { isPathInProject: () => commandError('No access') }],
    [
      'copying',
      {
        isPathInProject: () => false,
        copyFileToAssets: () => commandError('No access'),
      },
    ],
    [
      'finding the path',
      {
        isPathInProject: () => true,
        getRelativePath: () => commandError('No access'),
      },
    ],
  ])('fails with Rust’s error when %s fails', async (_, stubs) => {
    mockCommands(stubs)

    await expect(
      processFileToAssets({
        ...options,
        copyStrategy: 'only-if-outside-project',
      })
    ).rejects.toThrow('No access')
  })

  it("remembers where a copy landed for the Git tab, against the entry it's for", async () => {
    mockCommands({ copyFileToAssets: () => copied })

    await processFileToAssets(options)

    // Where Rust says it went, not worked out from the settings
    expect(useGitPanelStore.getState().added).toEqual({
      [post]: ['/site/src/assets/2024-01-15-image.png'],
    })
  })
})

describe('savePastedImage', () => {
  it('sends the image as base64 and remembers the copy for the Git tab', async () => {
    const saveImageToAssets = vi.fn(() => copied)
    mockCommands({ saveImageToAssets })

    const reference = await savePastedImage(
      new Blob(['png bytes'], { type: 'image/png' }),
      'image.png',
      options
    )

    expect(reference).toBe('../../assets/2024-01-15-image.png')
    expect(saveImageToAssets).toHaveBeenCalledWith(
      btoa('png bytes'),
      'image.png',
      {
        projectPath: '/site',
        collection: 'blog',
        assetsDirectory: 'src/assets',
        currentFilePath: post,
        useRelativePaths: true,
      }
    )
    expect(useGitPanelStore.getState().added).toEqual({
      [post]: ['/site/src/assets/2024-01-15-image.png'],
    })
  })
})

describe('extractFilename', () => {
  it.each([
    ['/Users/me/Downloads/my file (1).png', 'my file (1).png'],
    ['C:\\Users\\me\\Downloads\\notes.pdf', 'notes.pdf'],
    ['image.png', 'image.png'],
    ['/Users/me/Downloads/', ''],
  ])('takes %s as %o', (path, expected) => {
    expect(extractFilename(path)).toBe(expected)
  })
})
