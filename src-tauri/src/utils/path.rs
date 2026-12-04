//! Path normalization utilities for cross-platform consistency.
//!
//! Windows uses backslashes (`C:\Users\foo`) but our frontend assumes forward slashes.
//! By normalizing paths during serialization, the frontend works unchanged regardless
//! of the underlying platform.

use serde::{self, Serialize, Serializer};
use std::path::{Path, PathBuf};

/// Normalizes a path to use forward slashes for consistent frontend handling.
/// Windows paths like `C:\Users\foo` become `C:/Users/foo`.
pub fn normalize_path_for_serialization(path: &Path) -> String {
    path.display().to_string().replace('\\', "/")
}

/// Serialize a PathBuf as a normalized string with forward slashes.
/// Use with `#[serde(serialize_with = "serialize_path")]`
pub fn serialize_path<S>(path: &Path, serializer: S) -> Result<S::Ok, S::Error>
where
    S: Serializer,
{
    normalize_path_for_serialization(path).serialize(serializer)
}

/// Validates that a file path is within the project boundaries
///
/// This function prevents path traversal attacks by ensuring all file operations
/// stay within the current project root directory.
pub fn validate_project_path(
    file_path: impl AsRef<Path>,
    project_root: impl AsRef<Path>,
) -> Result<PathBuf, String> {
    let file_path = file_path.as_ref();
    let project_root = project_root.as_ref();

    // Resolve canonical paths to handle symlinks and .. traversal
    let canonical_file = dunce::canonicalize(file_path)
        .or_else(|_| {
            // If file doesn't exist, try to canonicalize parent and append filename
            if let (Some(parent), Some(filename)) = (file_path.parent(), file_path.file_name()) {
                dunce::canonicalize(parent).map(|p| p.join(filename))
            } else {
                Err(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    "Invalid file path",
                ))
            }
        })
        .map_err(|_| "Invalid file path".to_string())?;

    let canonical_root =
        dunce::canonicalize(project_root).map_err(|_| "Invalid project root".to_string())?;

    // Ensure file is within project bounds
    canonical_file
        .strip_prefix(&canonical_root)
        .map_err(|_| "File outside project directory".to_string())?;

    Ok(canonical_file)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn writes_paths_with_forward_slashes() {
        let cases = [
            ("/Users/danny/projects/test", "/Users/danny/projects/test"),
            ("posts/2024/my-post.md", "posts/2024/my-post.md"),
            (
                r"C:\Users\danny\projects\test",
                "C:/Users/danny/projects/test",
            ),
            (
                r"C:\Users/danny\projects/test",
                "C:/Users/danny/projects/test",
            ),
            (
                r"posts\2024\01\15\my-first-post.md",
                "posts/2024/01/15/my-first-post.md",
            ),
            (
                r"C:\Users\Some User\My Documents\project",
                "C:/Users/Some User/My Documents/project",
            ),
            ("/", "/"),
            ("", ""),
        ];
        for (path, expected) in cases {
            assert_eq!(
                normalize_path_for_serialization(Path::new(path)),
                expected,
                "{path:?}"
            );
        }
    }

    #[test]
    fn serializes_a_path_with_forward_slashes() {
        #[derive(Serialize)]
        struct Entry {
            #[serde(serialize_with = "serialize_path")]
            path: PathBuf,
        }

        let entry = Entry {
            path: PathBuf::from(r"C:\Users\test\file.md"),
        };
        assert_eq!(
            serde_json::to_string(&entry).unwrap(),
            r#"{"path":"C:/Users/test/file.md"}"#
        );
    }

    #[test]
    fn allows_only_paths_inside_the_project() {
        let dir = tempfile::tempdir().unwrap();
        // The project as the caller passes it, and as it resolves (macOS's
        // temp folder is behind a symlink)
        let project = dir.path().join("project");
        let real = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir_all(project.join("content")).unwrap();
        fs::write(project.join("content/post.md"), "").unwrap();
        fs::create_dir_all(dir.path().join("outside")).unwrap();
        fs::write(dir.path().join("outside/secret.md"), "").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.path().join("outside"), project.join("linked")).unwrap();

        let inside = |path: &str| Ok(real.join("project").join(path));
        let outside = || Err("File outside project directory".to_string());
        let cases = [
            ("content/post.md", inside("content/post.md")),
            ("content/../content/post.md", inside("content/post.md")),
            ("content/new.md", inside("content/new.md")),
            ("../outside/secret.md", outside()),
            ("../outside/new.md", outside()),
            #[cfg(unix)]
            ("linked/secret.md", outside()),
            #[cfg(unix)]
            ("linked/new.md", outside()),
            // The folder a new file goes in has to exist
            ("missing/new.md", Err("Invalid file path".to_string())),
        ];
        for (path, expected) in cases {
            assert_eq!(
                validate_project_path(project.join(path), &project),
                expected,
                "{path}"
            );
        }
    }
}
