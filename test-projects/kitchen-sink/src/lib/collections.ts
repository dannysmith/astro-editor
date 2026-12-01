// The collections with files, which get a page per entry, so `astro build`
// compiles every Markdown and MDX file, including the imports the component
// builder adds
export const PAGE_COLLECTIONS = [
  'articles',
  'notes',
  'allFieldTypes',
  'yamlQuirks',
  'projects',
  'logbook',
  'schemaless',
] as const
