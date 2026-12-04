use crate::utils::serialize_path;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct DirectoryInfo {
    pub name: String,          // Just the directory name
    pub relative_path: String, // Path from collection root (already normalized)
    #[specta(type = String)]
    #[serde(serialize_with = "serialize_path")]
    pub full_path: PathBuf, // Full filesystem path
}

impl DirectoryInfo {
    pub fn new(full_path: PathBuf, collection_root: &PathBuf) -> Result<Self, String> {
        let name = full_path
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "Invalid directory name".to_string())?
            .to_string();

        let relative_path = if let Ok(rel_path) = full_path.strip_prefix(collection_root) {
            // Convert to string and ensure forward slashes for cross-platform consistency
            rel_path.to_string_lossy().replace('\\', "/")
        } else {
            // If strip_prefix fails, just use the directory name
            name.clone()
        };

        Ok(Self {
            name,
            relative_path,
            full_path,
        })
    }
}
