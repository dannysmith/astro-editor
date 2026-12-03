use crate::utils::serialize_path;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct FileEntry {
    pub id: String,
    #[specta(type = String)]
    #[serde(serialize_with = "serialize_path")]
    pub path: PathBuf,
    pub name: String,
    pub extension: String,
    pub collection: String,
    #[specta(type = Option<f64>)]
    pub last_modified: Option<u64>,
    pub frontmatter: Option<IndexMap<String, Value>>, // Basic frontmatter for display → Record<string, unknown>
    /// Whether the collection's pattern includes it. Files it leaves out are
    /// only listed when the collection shows them dimmed.
    pub is_entry: bool,
}

impl FileEntry {
    pub fn new(path: PathBuf, collection: String, collection_root: PathBuf) -> Self {
        let name = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("unknown")
            .to_string();

        let extension = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();

        // Calculate relative path from collection root for proper ID generation
        let id = if let Ok(relative_path) = path.strip_prefix(&collection_root) {
            // Convert to string and ensure forward slashes for cross-platform consistency
            let relative_str = relative_path.to_string_lossy().replace('\\', "/");

            // Remove extension from relative path for the ID
            let id_path = if !extension.is_empty() {
                relative_str
                    .strip_suffix(&format!(".{extension}"))
                    .unwrap_or(&relative_str)
            } else {
                &relative_str
            };

            format!("{collection}/{id_path}")
        } else {
            // Not under the collection base: just its name
            format!("{collection}/{name}")
        };

        // Get file modification time
        let last_modified = std::fs::metadata(&path)
            .ok()
            .and_then(|metadata| metadata.modified().ok())
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|duration| duration.as_secs());

        Self {
            id,
            path,
            name,
            extension,
            collection,
            last_modified,
            frontmatter: None, // Set by with_frontmatter when the scan reads it
            is_entry: true,
        }
    }

    pub fn with_frontmatter(mut self, frontmatter: IndexMap<String, Value>) -> Self {
        self.frontmatter = Some(frontmatter);
        self
    }

    #[allow(dead_code)]
    pub fn is_markdown(&self) -> bool {
        matches!(self.extension.as_str(), "md" | "mdx")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_a_file_and_gives_it_an_id_relative_to_the_collection_base() {
        // (path, name, extension, id), for the collection `posts` based at /test/posts
        let cases = [
            (
                "/test/posts/hello-world.md",
                "hello-world",
                "md",
                "posts/hello-world",
            ),
            ("/test/posts/readme", "readme", "", "posts/readme"),
            (
                "/test/posts/hello-world_2024.md",
                "hello-world_2024",
                "md",
                "posts/hello-world_2024",
            ),
            (
                "/test/posts/2024/january/my-post.md",
                "my-post",
                "md",
                "posts/2024/january/my-post",
            ),
            ("/elsewhere/2024/stray.mdx", "stray", "mdx", "posts/stray"),
        ];
        for (path, name, extension, id) in cases {
            let entry = FileEntry::new(path.into(), "posts".into(), "/test/posts".into());
            assert_eq!(
                (
                    entry.name.as_str(),
                    entry.extension.as_str(),
                    entry.id.as_str()
                ),
                (name, extension, id),
                "{path}"
            );
        }
    }
}
