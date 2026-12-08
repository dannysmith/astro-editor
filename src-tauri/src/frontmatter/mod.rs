//! Splits a Markdown or MDX file into its frontmatter, its MDX import block
//! and its body, and puts it back together.
//!
//! The frontmatter is found as Astro finds it (`find_block`), read with
//! `crate::yaml`, and kept as the text it was written as. Saving a file whose
//! frontmatter wasn't edited writes that text back, so the file is unchanged
//! byte for byte (except that CRLF line endings become LF). An edit is
//! spliced into that text (`write`). See "Frontmatter and imports on disk" in
//! `docs/developer/saving-and-loading.md`.

use indexmap::IndexMap;
use serde_json::Value;
use std::path::Path;

use crate::mdx_esm::{skip_blank_line, split_esm_block};
use crate::yaml::{self, YamlError};

mod write;
pub(crate) use write::{assemble, write_block, FrontmatterSchema};

#[cfg(test)]
mod corpus_tests;
#[cfg(test)]
mod tests;

/// A content file, split for the editor
#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
pub struct MarkdownContent {
    pub frontmatter: IndexMap<String, Value>,
    pub content: String,
    /// The frontmatter block as written, from the top of the file through
    /// the closing `---` (without its line ending), including any byte order
    /// mark, blank lines and spaces after the fences. Empty when the file has
    /// none. Saving writes it back unchanged when the frontmatter wasn't edited
    pub raw_frontmatter: String,
    pub imports: String, // MDX imports to hide from editor
    /// Why the frontmatter couldn't be read, if it couldn't: the parser's
    /// error, with line numbers counted from the top of the file. The
    /// frontmatter is then empty, and saving writes `raw_frontmatter` back
    /// unchanged
    pub frontmatter_error: Option<String>,
}

/// A file's frontmatter block
struct Block {
    /// The block as written, through the closing fence, without its line ending
    text: String,
    /// The YAML between the fences, ending in a newline as Astro reads it, so
    /// a `|` block scalar that's the last key keeps its trailing newline
    yaml: String,
    /// How many lines come before the YAML
    yaml_line: usize,
}

/// A `---` line. Astro accepts anything after it, but only spaces are
/// allowed here: `---foo` is more likely a mistake than a fence
fn is_fence(line: &str) -> bool {
    line.trim_end() == "---"
}

/// The frontmatter block at the top of a file's `lines`, found as Astro finds
/// it: after an optional byte order mark and any blank lines, a `---` line,
/// up to the next one. `None` when there isn't one, including when the
/// opening `---` is never closed, which Astro reads as a file without
/// frontmatter (it's more likely a thematic break). TOML between `+++` fences
/// isn't read. Reads no further than the closing line, so the listings never
/// go through the body.
fn find_block<'a>(mut lines: impl Iterator<Item = &'a str>) -> Option<Block> {
    let mut text: Vec<&str> = vec![];
    // Blank lines, and a byte order mark, before the opening fence
    loop {
        let line = lines.next()?;
        text.push(line);
        let line = line.trim_start_matches('\u{feff}');
        if is_fence(line) {
            break;
        }
        if !line.trim().is_empty() {
            return None;
        }
    }
    let yaml_line = text.len();
    for line in lines {
        text.push(line);
        if is_fence(line) {
            let yaml_lines = &text[yaml_line..text.len() - 1];
            let mut yaml = yaml_lines.join("\n");
            if !yaml_lines.is_empty() {
                yaml.push('\n');
            }
            return Some(Block {
                text: text.join("\n"),
                yaml,
                yaml_line,
            });
        }
    }
    None
}

/// Whether a content file is MDX, the only kind with an import block
pub(crate) fn is_mdx(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("mdx"))
}

/// Splits a content file into its frontmatter (values and text), MDX import
/// block (only if `mdx`) and body. Frontmatter that can't be read comes back
/// empty, with its text and the error.
///
/// The one blank line `assemble` writes after the frontmatter is dropped, and
/// any more belong to the body, so a saved body always reads back exactly as
/// it was saved
pub(crate) fn parse_frontmatter(content: &str, mdx: bool) -> MarkdownContent {
    let text = content.replace("\r\n", "\n");

    let (frontmatter, raw_frontmatter, frontmatter_error, rest) = match find_block(text.lines()) {
        None => (IndexMap::new(), String::new(), None, text.as_str()),
        Some(block) => {
            let (values, error) = match yaml::mapping(&block.yaml) {
                Ok(values) => (values, None),
                Err(error) => {
                    let error = error.shifted(block.yaml_line as u64).to_string();
                    (IndexMap::new(), Some(error))
                }
            };
            // The block, through the closing fence's line ending
            let end = (block.text.len() + 1).min(text.len());
            (values, block.text, error, skip_blank_line(&text[end..]))
        }
    };

    let (imports, content) = if mdx {
        split_esm_block(rest)
    } else {
        (String::new(), rest.to_string())
    };

    MarkdownContent {
        frontmatter,
        content,
        raw_frontmatter,
        imports,
        frontmatter_error,
    }
}

/// A file's frontmatter as YAML text, found as `parse_frontmatter` finds it,
/// without reading the body. `None` when it has none.
pub(crate) fn frontmatter_yaml(content: &str) -> Option<String> {
    find_block(content.lines()).map(|block| block.yaml)
}

/// The values in a file's frontmatter, as `parse_frontmatter` reads them, for
/// the file listings, which don't need the body or the MDX imports
pub(crate) fn frontmatter_values(content: &str) -> Result<IndexMap<String, Value>, YamlError> {
    frontmatter_yaml(content).map_or_else(|| Ok(IndexMap::new()), |yaml| yaml::mapping(&yaml))
}
