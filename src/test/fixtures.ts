import type {
  Collection,
  FileEntry,
  GlobalSettings,
  ProjectScan,
  ResolvedProjectSettings,
} from '@/lib/bindings'

/**
 * A browsable glob collection in `/site/src/content/<name>`, with every setting
 * at its convention, as `scan_project` resolves one with no schema
 */
export function makeCollection(
  overrides: Partial<Collection> & { name: string }
): Collection {
  const path = `/site/src/content/${overrides.name}`
  return {
    kind: 'glob',
    loaderName: null,
    inlineLoader: false,
    path,
    base: path,
    patterns: ['**/[^_]*.{md,mdx}'],
    patternError: null,
    folderSource: 'config',
    folderStatus: 'ok',
    schemaStatus: 'none',
    schemaError: null,
    completeSchema: null,
    settings: {
      skippedFiles: { value: 'hide', source: 'convention' },
      titleField: { value: 'title', source: 'convention' },
      descriptionField: { value: 'description', source: 'convention' },
      publishedDateField: {
        value: ['pubDate', 'date', 'publishedDate'],
        source: 'convention',
      },
      draftField: { value: 'draft', source: 'convention' },
      defaultSort: { value: null, source: 'convention' },
      newFileType: { value: 'md', source: 'global' },
      fileNamePattern: { value: '{YYYY-MM-DD}', source: 'convention' },
      urlPattern: { value: null, source: 'convention' },
      assetsDirectory: { value: 'src/assets', source: 'convention' },
      useAbsoluteAssetPaths: { value: false, source: 'convention' },
    },
    ...overrides,
  }
}

/** A project scan with these collections and conventional project settings */
export function makeScan(
  collections: Collection[],
  projectSettings: Partial<ResolvedProjectSettings> = {}
): ProjectScan {
  return {
    configPath: 'src/content.config.ts',
    configError: null,
    fallback: false,
    favicon: null,
    projectSettings: {
      contentDirectory: { value: 'src/content', source: 'convention' },
      mdxComponentsDirectories: {
        value: ['src/components/mdx'],
        source: 'convention',
      },
      addComponentImports: { value: false, source: 'convention' },
      reorderFrontmatter: { value: false, source: 'convention' },
      gitPanel: { value: false, source: 'convention' },
      assetsDirectory: { value: 'src/assets', source: 'convention' },
      useAbsoluteAssetPaths: { value: false, source: 'convention' },
      ...projectSettings,
    },
    collections,
    projectFile: null,
  }
}

/**
 * A Markdown entry as `scan_directory` lists one, named by its id: `blog/post`
 * is `/site/src/content/blog/post.md`, and `blog/2024/post` is in a subfolder
 */
export function makeFileEntry(
  id: string,
  overrides: Partial<FileEntry> = {}
): FileEntry {
  const [collection = '', ...rest] = id.split('/')
  const relative = rest.join('/')
  const extension = overrides.extension ?? 'md'
  return {
    id,
    name: rest.at(-1) ?? '',
    path: `/site/src/content/${collection}/${relative}.${extension}`,
    extension,
    collection,
    last_modified: null,
    frontmatter: null,
    is_entry: true,
    ...overrides,
  }
}

/** Global settings at their defaults, as a first launch writes them */
export function makeGlobalSettings(
  general: Partial<GlobalSettings['general']> = {}
): GlobalSettings {
  return {
    general: {
      ideCommand: '',
      theme: 'system',
      highlights: {
        nouns: false,
        verbs: false,
        adjectives: false,
        adverbs: false,
        conjunctions: false,
      },
      autoSaveDelay: 2,
      defaultFileType: 'md',
      permanentlyDeleteFiles: false,
      outsideChanges: false,
      ...general,
    },
    appearance: { headingColor: {} },
    copyedit: {
      dialect: 'american',
      checks: { spelling: false, grammar: false, style: false },
      dictionary: [],
    },
    version: 2,
  }
}
