import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import type { EditorView } from '@codemirror/view'
import type { ImportPlan, MdxComponent, PropImports } from '@/types'
import type { commands } from '@/lib/bindings'
import { queryClient } from '../lib/query-client'
import { queryKeys } from '../lib/query-keys'
import { toast } from '../lib/toast'
import { commandError, mockCommands } from '../test/ipc'
import { makeEditor } from '../test/editor'
import { makeCollection, makeFileEntry, makeScan } from '../test/fixtures'
import { useComponentBuilderStore } from './componentBuilderStore'
import { useEditorStore } from './editorStore'
import { useProjectStore } from './projectStore'

type PlanComponentImport = (
  ...args: Parameters<typeof commands.planComponentImport>
) => Promise<ImportPlan | null>

let planComponentImport: ReturnType<typeof vi.fn<PlanComponentImport>>

/** A component with an image prop and a collection-entry prop */
const figure: MdxComponent = {
  name: 'Figure',
  file_path: 'src/components/mdx/Figure.astro',
  props: [
    {
      name: 'image',
      prop_type: 'ImageMetadata',
      kind: { kind: 'image' },
      is_optional: true,
      default_value: null,
      description: null,
    },
    {
      name: 'related',
      prop_type: "CollectionEntry<'articles'>",
      kind: { kind: 'collectionEntry', collection: 'articles' },
      is_optional: true,
      default_value: null,
      description: null,
    },
  ],
  has_slot: false,
  description: null,
  framework: 'astro',
  import_source: null,
  named_export: false,
  slot_template: null,
}

const rocket = { file_name: 'rocket.png', specifier: './rocket.png' }
const first = { collection: 'articles', id: 'first-article' }

/** A plan that adds Figure's import, and names the given props' picks */
function planWith(names: Record<string, string> = {}): ImportPlan {
  return {
    imports: "import Figure from '../../components/mdx/Figure.astro'",
    added: ["import Figure from '../../components/mdx/Figure.astro'"],
    existing: null,
    names,
  }
}

/** The site's scan, with the project setting that decides whether to plan imports */
function seedScan(addComponentImports: boolean) {
  queryClient.setQueryData(
    queryKeys.collections('/site'),
    makeScan([makeCollection({ name: 'notes' })], {
      addComponentImports: { value: addComponentImports, source: 'set' },
    })
  )
}

/** The picks the last plan was asked for */
function lastPicks(): PropImports | undefined {
  return planComponentImport.mock.lastCall?.[6]
}

/** Opens the builder on Figure in an empty editor, and waits for its first plan */
async function select(): Promise<EditorView> {
  const view = makeEditor('')
  useComponentBuilderStore.getState().open(view)
  useComponentBuilderStore.getState().selectComponent(figure)
  await vi.waitFor(() =>
    expect(useComponentBuilderStore.getState().planning).toBe(false)
  )
  return view
}

/** Promises that settle when told to, for answers that arrive out of order */
function deferred() {
  let resolve: (plan: ImportPlan | null) => void = () => {}
  const promise = new Promise<ImportPlan | null>(r => (resolve = r))
  return { promise, resolve }
}

const flush = () => new Promise(r => setTimeout(r, 0))

describe('componentBuilderStore imports', () => {
  beforeAll(() => {
    // Inserting focuses the editor, which measures it on the next frame, and
    // jsdom has no layout to measure
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  })

  beforeEach(() => {
    planComponentImport = vi.fn<PlanComponentImport>(() =>
      Promise.resolve(planWith())
    )
    mockCommands({ planComponentImport })
    seedScan(true)
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({
      isLoaded: true,
      currentFile: makeFileEntry('notes/a', { extension: 'mdx' }),
      imports: '',
      isDirty: false,
    })
  })

  it('adds the planned import on insert', async () => {
    const view = await select()
    await useComponentBuilderStore.getState().insert()
    expect(view.state.doc.toString()).toBe('<Figure />')
    expect(useEditorStore.getState().imports).toBe(planWith().imports)
    expect(useEditorStore.getState().isDirty).toBe(true)
  })

  it("doesn't insert into a file opened while it plans", async () => {
    const view = await select()
    const pending = deferred()
    planComponentImport.mockReturnValueOnce(pending.promise)

    const inserting = useComponentBuilderStore.getState().insert()
    useEditorStore.setState({
      isLoaded: true,
      currentFile: makeFileEntry('notes/b', { extension: 'mdx' }),
    })
    pending.resolve(planWith())
    await inserting

    expect(view.state.doc.toString()).toBe('')
    expect(useEditorStore.getState().imports).toBe('')
  })

  it('plans again on insert, against the file as it is then', async () => {
    const pending = deferred()
    planComponentImport.mockReturnValueOnce(pending.promise)
    useComponentBuilderStore.getState().open(makeEditor(''))
    useComponentBuilderStore.getState().selectComponent(figure)

    // Insert before the first plan arrives, after the block changed on disk
    useEditorStore.setState({ imports: "import a from 'a'" })
    await useComponentBuilderStore.getState().insert()
    expect(planComponentImport.mock.lastCall?.[3]).toBe("import a from 'a'")
    expect(useEditorStore.getState().imports).toBe(planWith().imports)
  })

  it('still inserts, and can insert again, when planning throws', async () => {
    const view = await select()
    // An IPC failure, which the bindings rethrow, rather than a Rust error
    planComponentImport.mockRejectedValue(new Error('IPC failed'))
    await useComponentBuilderStore.getState().insert()
    expect(view.state.doc.toString()).toBe('<Figure />')
    expect(useEditorStore.getState().imports).toBe('')

    const again = await select()
    await useComponentBuilderStore.getState().insert()
    expect(again.state.doc.toString()).toBe('<Figure />')
  })

  it('adds nothing with the switch off', async () => {
    await select()
    useComponentBuilderStore.getState().setAddImport(false)
    await useComponentBuilderStore.getState().insert()
    expect(useEditorStore.getState().imports).toBe('')
  })

  it("doesn't plan when the project setting is off", async () => {
    seedScan(false)
    await select()
    expect(planComponentImport).not.toHaveBeenCalled()
    expect(useComponentBuilderStore.getState().importPlan).toBeNull()
  })

  it('drops a plan that arrives after going back to the list', async () => {
    const pending = deferred()
    planComponentImport.mockReturnValueOnce(pending.promise)
    useComponentBuilderStore.getState().open(makeEditor(''))
    useComponentBuilderStore.getState().selectComponent(figure)
    useComponentBuilderStore.getState().back()

    pending.resolve(planWith())
    await flush()
    expect(useComponentBuilderStore.getState().importPlan).toBeNull()
  })

  it('uses the newest plan when picks are answered out of order', async () => {
    await select()
    const a = deferred()
    const b = deferred()
    planComponentImport.mockReturnValueOnce(a.promise)
    planComponentImport.mockReturnValueOnce(b.promise)

    void useComponentBuilderStore.getState().setImage('image', rocket)
    void useComponentBuilderStore.getState().setEntry('related', first)
    // The second pick builds on the first
    await vi.waitFor(() => expect(planComponentImport).toHaveBeenCalledTimes(3))
    expect(lastPicks()).toEqual({
      images: [{ ...rocket, prop: 'image' }],
      entries: [{ ...first, prop: 'related' }],
    })

    b.resolve(planWith({ image: 'rocket', related: 'firstArticle' }))
    a.resolve(planWith({ image: 'rocket' }))
    await flush()
    expect(useComponentBuilderStore.getState().importPlan?.names).toEqual({
      image: 'rocket',
      related: 'firstArticle',
    })
  })

  it('inserts picks as the names they were imported and loaded as', async () => {
    const view = await select()
    planComponentImport.mockResolvedValue(
      planWith({ image: 'rocket', related: 'firstArticle' })
    )
    await useComponentBuilderStore.getState().setImage('image', rocket)
    await useComponentBuilderStore.getState().setEntry('related', first)
    await useComponentBuilderStore.getState().insert()
    expect(view.state.doc.toString()).toBe(
      '<Figure image={rocket} related={firstArticle} />'
    )
  })

  it('inserts picks as their path and id when there are no imports', async () => {
    // With the switch off, or when nothing could be planned
    for (const off of [true, false]) {
      const view = await select()
      await useComponentBuilderStore.getState().setImage('image', rocket)
      await useComponentBuilderStore.getState().setEntry('related', first)
      if (off) {
        useComponentBuilderStore.getState().setAddImport(false)
      } else {
        planComponentImport.mockResolvedValue(null)
      }
      await useComponentBuilderStore.getState().insert()
      expect(view.state.doc.toString(), `switch off: ${off}`).toBe(
        '<Figure image="./rocket.png" related="first-article" />'
      )
    }
  })

  it("drops an image that can't be imported", async () => {
    const error = vi.spyOn(toast, 'error')
    await select()
    planComponentImport.mockReturnValueOnce(commandError('b.png is in public/'))
    await useComponentBuilderStore
      .getState()
      .setImage('image', { file_name: 'b.png', specifier: '/public/b.png' })
    expect(error).toHaveBeenCalledWith('Couldn’t use that image', {
      description: 'b.png is in public/',
    })
    expect(useComponentBuilderStore.getState().images).toEqual({})
  })
})
