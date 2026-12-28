import { useEffect, useState, type ReactNode } from 'react'
import { Check, Copy, ExternalLink, Files } from 'lucide-react'
import {
  commands,
  type Collection,
  type CollectionSettings,
  type DefaultSort,
  type FileType,
  type ProjectScan,
  type Resolved,
} from '@/lib/bindings'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { usePreferences } from '../../hooks/usePreferences'
import { DOCS_URLS } from '../../lib/docs-urls'
import { getSortOptionsForCollection } from '../../lib/files/sorting'
import { isRelativeToEntry } from '../../lib/project-scan'
import { FieldType, type CompleteSchema } from '../../lib/schema'
import { useCollectionFilesQuery } from '../../hooks/queries/useCollectionFilesQuery'
import { useNewFileTemplateQuery } from '../../hooks/queries/useNewFileTemplateQuery'
import { openInIde } from '../../lib/ide'
import { toast } from '../../lib/toast'
import {
  defaultSortChoices,
  describeOrigin,
  describeImageFolder,
  exampleImagePath,
  frontmatterKeysOfType,
  resetTarget,
} from '../../lib/project-settings/describe'
import { chooseProjectFolder } from '../../lib/project-settings/actions'
import {
  collectionProblems,
  PROJECT_FILE,
  relativePath,
} from '../../lib/project-settings/status'
import { PreferencesTextInput } from '../preferences/PreferencesTextInput'
import { DocsLink } from '../preferences/DocsLink'
import { NoteCallout, ProblemCallout, WithCode } from './Problems'
import {
  FolderInput,
  FoundValue,
  PageHeader,
  PageIcon,
  Setting,
  SettingSelect,
  SettingsGroup,
} from './Setting'
import { SchemaFields } from './SchemaFields'
import { FileNamePatternInput } from './FileNamePatternInput'

type FieldSetting =
  | 'titleField'
  | 'descriptionField'
  | 'publishedDateField'
  | 'draftField'

/** The first choice of a dropdown: unset, so AE decides */
const AUTOMATIC = 'automatic'

const FILE_TYPES: Record<FileType, string> = { md: 'Markdown', mdx: 'MDX' }

const IMAGE_PATHS = {
  relative: 'Relative to the file',
  absolute: 'From the project root',
}

const COPIED_MS = 1500

/** An icon button that copies `path`, showing a tick once it has */
function CopyPathButton({ path }: { path: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = () => {
    void commands.copyTextToClipboard(path).then(result => {
      if (result.status === 'error') {
        toast.error("Couldn't copy the path", { description: result.error })
      } else {
        setCopied(true)
      }
    })
  }

  const Icon = copied ? Check : Copy
  return (
    <Button
      variant="outline"
      size="icon-sm"
      onClick={copy}
      title={copied ? 'Copied' : 'Copy Path'}
      aria-label="Copy Path"
    >
      <Icon />
    </Button>
  )
}

/** A dropdown's first choice when the project's .astro-editor.json gives it */
const fromFile = (value: ReactNode) => (
  <FoundValue source={`From ${PROJECT_FILE}`} value={value} />
)

/**
 * A collection of Markdown files: where it comes from and anything wrong,
 * its settings, and its schema's fields
 */
export function CollectionPage({
  collection,
  schema,
  scan,
  projectPath,
}: {
  collection: Collection
  schema: CompleteSchema | null
  scan: ProjectScan
  projectPath: string
}) {
  const { projectSettings, updateCollectionSettings, globalSettings } =
    usePreferences()
  const stored = projectSettings?.collections[collection.name] ?? {}
  // What the project's .astro-editor.json gives, under what the writer set
  const shared = scan.projectFile?.settings.collections[collection.name] ?? {}
  const resolved = collection.settings
  const folder = relativePath(collection.path, projectPath)

  const ideCommand = globalSettings?.general.ideCommand
  const { data: template } = useNewFileTemplateQuery(collection, projectPath)

  const update = (settings: Partial<CollectionSettings>) =>
    void updateCollectionSettings(collection.name, settings)
  const reset = (key: keyof CollectionSettings) => () =>
    update({ [key]: undefined })
  const chooseFolder = () =>
    void chooseProjectFolder(projectPath).then(chosen => {
      if (chosen) update({ folder: chosen })
    })

  // Without a generated schema, field mappings offer the keys the files have
  const schemaComplete = collection.schemaStatus === 'complete'
  const filesQuery = useCollectionFilesQuery(
    projectPath,
    schemaComplete ? undefined : collection
  )
  const files = filesQuery.data ?? []

  /**
   * A dropdown of the fields of a type, for a field mapping: the schema's, or
   * without a generated schema, the keys the files have
   */
  const fieldSelect = (
    key: FieldSetting,
    type: FieldType.String | FieldType.Date | FieldType.Boolean,
    labelId: string
  ) => {
    const value: Resolved<string | string[] | null> = resolved[key]
    const schemaFields = (schema?.fields ?? []).filter(f => f.type === type)
    const optional = new Set(
      schemaFields.filter(f => !f.required).map(f => f.name)
    )
    const fileKeys = schemaComplete ? [] : frontmatterKeysOfType(files, type)
    // The stored field too, in case it's no longer offered
    const names = new Set([
      ...schemaFields.map(f => f.name),
      ...fileKeys,
      ...(stored[key] ? [stored[key]] : []),
    ])
    const none = <span className="text-muted-foreground">None</span>
    // Without a generated schema, the usual names (`title`; `pubDate`, `date`
    // or `publishedDate`) are read from the files, so say which they use
    const inFiles = [value.value].flat().find(name => fileKeys.includes(name!))
    const sharedField = shared[key]
    const automatic = sharedField ? (
      fromFile(sharedField)
    ) : value.source === 'schema' ? (
      <FoundValue source="Detected" value={[value.value].flat().join(', ')} />
    ) : value.source === 'convention' && filesQuery.isSuccess ? (
      inFiles ? (
        <FoundValue source="Found in files" value={inFiles} />
      ) : (
        none
      )
    ) : value.source === 'missing' ? (
      none
    ) : (
      <span className="text-muted-foreground">Automatic</span>
    )
    return (
      <SettingSelect
        labelId={labelId}
        value={stored[key] ?? AUTOMATIC}
        onChange={next =>
          update({ [key]: next === AUTOMATIC ? undefined : next })
        }
        choices={[
          { value: AUTOMATIC, label: automatic },
          ...[...names].map(name => ({
            value: name,
            label: (
              <>
                {name}
                {optional.has(name) && (
                  <span className="ml-1 text-muted-foreground">(optional)</span>
                )}
              </>
            ),
          })),
        ]}
      />
    )
  }

  // Patterns like `**/index.md` give each entry a folder
  const folderPerEntry = Boolean(
    collection.patterns?.length &&
    collection.patterns.every(p => /(^|\/)index\.[^/]+$/.test(p))
  )

  const sortOptions = getSortOptionsForCollection(schema)
  const sortChoices = defaultSortChoices(sortOptions)
  const sortKey = (sort: DefaultSort) => `${sort.mode}:${sort.direction}`
  const sortValue = stored.defaultSort ? sortKey(stored.defaultSort) : AUTOMATIC
  const fileSort = shared.defaultSort
  const fileSortLabel =
    fileSort &&
    (sortChoices.find(c => c.value === sortKey(fileSort))?.label ??
      sortKey(fileSort))
  // Without one set here or in the project file, Starlight's docs sort by
  // `sidebar.order`, lowest first, as Rust's `default_sort` decides from the
  // schema. Worked out here rather than read from the resolved setting, which
  // is the user's once they set one
  const detectedSort = sortOptions.some(
    o => o.id === 'order' && o.field === 'sidebar.order'
  )
    ? sortChoices.find(c => c.value === 'order:asc')?.label
    : undefined

  const globalFileType = globalSettings?.general.defaultFileType ?? 'md'
  const projectAbsolute = scan.projectSettings.useAbsoluteAssetPaths.value
  const imagePaths =
    stored.useAbsoluteAssetPaths === undefined
      ? AUTOMATIC
      : stored.useAbsoluteAssetPaths
        ? 'absolute'
        : 'relative'
  const assets = resolved.assetsDirectory
  // Neither the writer nor the project file gives the collection its own
  const assetsFromProject =
    stored.assetsDirectory === undefined &&
    shared.assetsDirectory === undefined &&
    assets.source !== 'convention'

  return (
    <div className="space-y-6">
      <PageHeader icon={<PageIcon icon={Files} />} title={collection.name}>
        <WithCode text={describeOrigin(collection, scan)} />
      </PageHeader>

      {collectionProblems(collection, projectPath).map(problem => (
        <ProblemCallout
          key={problem.message}
          problem={problem}
          action={
            problem.action === 'chooseFolder' && (
              <Button size="sm" onClick={chooseFolder}>
                Choose Folder…
              </Button>
            )
          }
        />
      ))}

      {collection.schemaStatus === 'none' && (
        <NoteCallout
          message="It has no schema, so its fields are edited as plain text, without types, defaults or required markers."
          fix={
            scan.configPath && collection.kind !== 'folder'
              ? `To get them, give it a \`schema\` in \`${scan.configPath}\`.`
              : undefined
          }
        />
      )}

      <SettingsGroup title="Files">
        <Setting
          label="Folder"
          source={collection.folderSource}
          onReset={reset('folder')}
          resetTo={resetTarget(
            shared.folder,
            collection.kind === 'glob'
              ? "the content config's folder"
              : collection.kind === 'legacy'
                ? `src/content/${collection.name}`
                : `${collection.kind === 'unknown' ? 'the folder Astro last loaded it from, or ' : ''}${scan.projectSettings.contentDirectory.value}/${collection.name}`
          )}
        >
          {({ id }) => (
            <FolderInput
              id={id}
              value={stored.folder ?? ''}
              placeholder={folder}
              start={
                collection.folderStatus === 'ok' ? collection.path : projectPath
              }
              onChange={value => update({ folder: value })}
            />
          )}
        </Setting>

        <Setting
          label="Show files Astro skips"
          help={
            <WithCode text="Such as drafts named `_draft.md`. They're shown dimmed." />
          }
          source={resolved.skippedFiles.source}
          onReset={reset('skippedFiles')}
          resetTo={resetTarget(shared.skippedFiles, 'off')}
        >
          {({ id }) => (
            <Switch
              id={id}
              checked={resolved.skippedFiles.value === 'dim'}
              onCheckedChange={checked =>
                update({ skippedFiles: checked ? 'dim' : 'hide' })
              }
            />
          )}
        </Setting>

        <Setting
          label="Sort"
          help="The file list's order, until you change it there."
          source={resolved.defaultSort.source}
          controlNamesFile
          onReset={reset('defaultSort')}
          resetTo={resetTarget(fileSort, detectedSort ?? 'newest first')}
        >
          {({ labelId }) => (
            <SettingSelect
              labelId={labelId}
              value={sortValue}
              onChange={value =>
                update({
                  defaultSort: sortChoices.find(c => c.value === value)?.sort,
                })
              }
              choices={[
                {
                  value: AUTOMATIC,
                  label: fileSortLabel ? (
                    fromFile(fileSortLabel)
                  ) : detectedSort ? (
                    <FoundValue source="Detected" value={detectedSort} />
                  ) : (
                    <FoundValue source="Default" value="newest first" />
                  ),
                },
                ...sortChoices,
              ]}
            />
          )}
        </Setting>
      </SettingsGroup>

      <SettingsGroup title="New Files">
        <Setting
          label="Type"
          help={
            resolved.newFileType.source === 'config' &&
            'The only type its pattern includes.'
          }
          source={resolved.newFileType.source}
          controlNamesFile
          onReset={reset('defaultFileType')}
          resetTo={resetTarget(shared.defaultFileType, 'the global preference')}
        >
          {({ labelId }) =>
            resolved.newFileType.source === 'config' ? (
              <span className="text-sm">
                {FILE_TYPES[resolved.newFileType.value]}
              </span>
            ) : (
              <SettingSelect
                labelId={labelId}
                value={stored.defaultFileType ?? AUTOMATIC}
                onChange={value =>
                  update({
                    defaultFileType:
                      value === AUTOMATIC ? undefined : (value as FileType),
                  })
                }
                choices={[
                  {
                    value: AUTOMATIC,
                    label: shared.defaultFileType ? (
                      fromFile(FILE_TYPES[shared.defaultFileType])
                    ) : (
                      <FoundValue
                        source="Global preference"
                        value={FILE_TYPES[globalFileType]}
                      />
                    ),
                  },
                  { value: 'md', label: FILE_TYPES.md },
                  { value: 'mdx', label: FILE_TYPES.mdx },
                ]}
              />
            )
          }
        </Setting>

        <Setting
          label="Name"
          help={
            <DocsLink href={DOCS_URLS.fileNamePatterns}>
              Pattern syntax
            </DocsLink>
          }
          source={resolved.fileNamePattern.source}
          onReset={reset('fileNamePattern')}
          resetTo={resetTarget(shared.fileNamePattern, '{YYYY-MM-DD}')}
          wide
        >
          {({ id }) => (
            <FileNamePatternInput
              id={id}
              value={resolved.fileNamePattern.value}
              fileName={stem =>
                folderPerEntry
                  ? `${stem}/index.${resolved.newFileType.value}`
                  : `${stem}.${resolved.newFileType.value}`
              }
              onChange={pattern => update({ fileNamePattern: pattern })}
            />
          )}
        </Setting>

        {template && (
          <Setting
            label="Template"
            help={
              <>
                <WithCode
                  text={`New files start from \`${relativePath(template, projectPath)}\`.`}
                />{' '}
                <DocsLink href={DOCS_URLS.templates}>Learn more</DocsLink>
              </>
            }
            source="convention"
          >
            {() => (
              <div className="flex gap-2">
                <CopyPathButton path={template} />
                {ideCommand && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void openInIde(template, ideCommand)}
                  >
                    <ExternalLink /> Open in IDE
                  </Button>
                )}
              </div>
            )}
          </Setting>
        )}
      </SettingsGroup>

      <SettingsGroup
        title="Frontmatter"
        note={<DocsLink href={DOCS_URLS.specialFields}>Learn more</DocsLink>}
      >
        <Setting
          label="Title"
          help="Shown as each file's name in the file list, and as the title in the frontmatter panel."
          source={resolved.titleField.source}
          controlNamesFile
          onReset={reset('titleField')}
          resetTo={resetTarget(shared.titleField, 'automatic')}
        >
          {({ labelId }) =>
            fieldSelect('titleField', FieldType.String, labelId)
          }
        </Setting>
        <Setting
          label="Description"
          help="Gets a larger text box in the frontmatter panel."
          source={resolved.descriptionField.source}
          controlNamesFile
          onReset={reset('descriptionField')}
          resetTo={resetTarget(shared.descriptionField, 'automatic')}
        >
          {({ labelId }) =>
            fieldSelect('descriptionField', FieldType.String, labelId)
          }
        </Setting>
        <Setting
          label="Published date"
          help="Shown beside each file in the file list, and used to sort it."
          source={resolved.publishedDateField.source}
          controlNamesFile
          onReset={reset('publishedDateField')}
          resetTo={resetTarget(shared.publishedDateField, 'automatic')}
        >
          {({ labelId }) =>
            fieldSelect('publishedDateField', FieldType.Date, labelId)
          }
        </Setting>
        <Setting
          label="Draft"
          help="Shows a Draft badge, and lets you filter drafts."
          source={resolved.draftField.source}
          controlNamesFile
          onReset={reset('draftField')}
          resetTo={resetTarget(shared.draftField, 'automatic')}
        >
          {({ labelId }) =>
            fieldSelect('draftField', FieldType.Boolean, labelId)
          }
        </Setting>
      </SettingsGroup>

      <SettingsGroup title="Images and Links">
        <Setting
          label="Image folder"
          help={
            <WithCode
              text={`${assetsFromProject ? "The project's folder. " : ''}${describeImageFolder(assets.value, collection.name)}`}
            />
          }
          source={assets.source}
          onReset={reset('assetsDirectory')}
          resetTo={resetTarget(
            shared.assetsDirectory,
            scan.projectSettings.assetsDirectory.value
          )}
        >
          {({ id }) => (
            <FolderInput
              id={id}
              value={stored.assetsDirectory ?? ''}
              placeholder={assets.value}
              start={`${projectPath}/${isRelativeToEntry(assets.value) ? folder : assets.value}`}
              onChange={value => update({ assetsDirectory: value })}
            />
          )}
        </Setting>

        <Setting
          label="Image paths"
          help={
            <WithCode
              text={`Like \`${exampleImagePath(folder, assets.value, collection.name, resolved.useAbsoluteAssetPaths.value)}\``}
            />
          }
          source={resolved.useAbsoluteAssetPaths.source}
          controlNamesFile
          onReset={reset('useAbsoluteAssetPaths')}
          resetTo={resetTarget(
            shared.useAbsoluteAssetPaths,
            "the project's setting"
          )}
        >
          {({ labelId }) => (
            <SettingSelect
              labelId={labelId}
              value={imagePaths}
              onChange={value =>
                update({
                  useAbsoluteAssetPaths:
                    value === AUTOMATIC ? undefined : value === 'absolute',
                })
              }
              choices={[
                {
                  value: AUTOMATIC,
                  label:
                    shared.useAbsoluteAssetPaths === undefined ? (
                      <FoundValue
                        source="Project setting"
                        value={
                          projectAbsolute
                            ? IMAGE_PATHS.absolute
                            : IMAGE_PATHS.relative
                        }
                      />
                    ) : (
                      fromFile(
                        shared.useAbsoluteAssetPaths
                          ? IMAGE_PATHS.absolute
                          : IMAGE_PATHS.relative
                      )
                    ),
                },
                { value: 'relative', label: IMAGE_PATHS.relative },
                { value: 'absolute', label: IMAGE_PATHS.absolute },
              ]}
            />
          )}
        </Setting>

        <Setting
          label="Link URLs"
          help={
            <WithCode text="For links you insert with the Content Finder. `{slug}` is the file's slug." />
          }
          source={resolved.urlPattern.source}
          onReset={reset('urlPattern')}
          resetTo={resetTarget(shared.urlPattern, 'none')}
        >
          {({ id }) => (
            <PreferencesTextInput
              id={id}
              value={stored.urlPattern ?? ''}
              placeholder={shared.urlPattern ?? 'None'}
              onCommit={value => update({ urlPattern: value })}
              className="font-mono text-xs"
            />
          )}
        </Setting>
      </SettingsGroup>

      <SchemaFields collection={collection} schema={schema} />
    </div>
  )
}
