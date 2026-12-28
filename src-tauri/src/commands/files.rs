use chrono::Local;
use indexmap::IndexMap;
use pathdiff::diff_paths;
use serde_json::Value;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use tauri::{path::BaseDirectory, Manager};

use crate::collections::ASSETS_DIR;
use crate::commands::run_blocking;
use crate::content_config::normalize;
use crate::frontmatter::{
    assemble, is_mdx, parse_frontmatter, write_block, FrontmatterSchema, MarkdownContent,
};
use crate::heic;
use crate::utils::{normalize_path_for_serialization, validate_project_path};

/// Held while AE reads an entry for the editor or saves one, so a read never
/// lands in the middle of a save. `fs::write` empties a file before writing
/// it, and AE reloads the open entry after each save, which can overlap the
/// next save (Cmd+S during an auto-save): the reload would read an empty or
/// half-written entry into the editor, and the next save would write it back.
/// Other apps' writes aren't covered; they're theirs to make safe.
static ENTRY_IO: Mutex<()> = Mutex::new(());

fn read_entry(path: &Path) -> io::Result<String> {
    let _held = ENTRY_IO.lock().unwrap_or_else(PoisonError::into_inner);
    std::fs::read_to_string(path)
}

/// Writes the entry in place, so it keeps its inode (see
/// `saving-and-loading.md`), unless its body on disk is no longer
/// `disk_content`, the body the editor last had from it. Then it changed on
/// disk, and writing would lose that change: nothing is written, and the body
/// on disk is returned for the editor to merge. A file that's gone is written.
/// A write that fails partway is undone where it can be, since writing in
/// place empties the file first, and what's left would read as a change on
/// disk that deleted the writer's text
fn write_entry(path: &Path, text: &str, disk_content: &str) -> io::Result<Option<String>> {
    let _held = ENTRY_IO.lock().unwrap_or_else(PoisonError::into_inner);
    let current = match std::fs::read_to_string(path) {
        Ok(current) => Some(current),
        Err(e) if e.kind() == io::ErrorKind::NotFound => None,
        Err(e) => return Err(e),
    };
    if let Some(current) = &current {
        let body = parse_frontmatter(current, is_mdx(path)).content;
        if body != disk_content {
            return Ok(Some(body));
        }
    }
    std::fs::write(path, text).inspect_err(|_| {
        if let Some(current) = &current {
            let _ = std::fs::write(path, current);
        }
    })?;
    Ok(None)
}

/// Calculates the relative path from the current file to an asset
///
/// # Arguments
/// * `current_file_path` - Absolute path to the current markdown file
/// * `project_path` - Absolute path to the project root
/// * `project_relative_asset_path` - Path to the asset relative to project root (e.g., "src/assets/image.png")
///
/// # Returns
/// Relative path from the file's directory to the asset (e.g., "../../assets/image.png")
fn calculate_relative_path(
    current_file_path: &str,
    project_path: &str,
    project_relative_asset_path: &str,
) -> Result<String, String> {
    // Get directory containing the current markdown file
    let current_file = Path::new(current_file_path);
    let current_file_dir = current_file.parent().ok_or("Invalid current file path")?;

    // Get the asset's full path
    let asset_full_path = Path::new(project_path).join(project_relative_asset_path);

    // Calculate relative path from file directory to asset
    let relative_path = diff_paths(&asset_full_path, current_file_dir)
        .ok_or("Could not calculate relative path")?;

    // Convert to string with forward slashes (Markdown convention)
    let path_string = relative_path.to_string_lossy().replace('\\', "/");

    // Ensure ./ prefix for same-directory files (clearer than bare filename)
    let final_path = if path_string.starts_with("../") {
        path_string
    } else {
        format!("./{path_string}")
    };

    Ok(final_path)
}

#[tauri::command]
#[specta::specta]
pub async fn read_file(file_path: String, project_root: String) -> Result<String, String> {
    let validated_path = validate_project_path(&file_path, &project_root)?;
    std::fs::read_to_string(&validated_path).map_err(|e| format!("Failed to read file: {e}"))
}

/// Creates a file from its parts, as `save_markdown_content` saves one.
/// `raw_frontmatter` is a template's frontmatter block, or empty: the
/// `frontmatter` values are spliced into it, keeping its keys' order and
/// text, or written in schema order when it's empty. Without `frontmatter`,
/// `raw_frontmatter` is written as it is. Returns the new file's path, with
/// `/` on Windows too
// A command's arguments are its IPC payload, so there's no struct to gather
// them in that wouldn't just be this list
#[allow(clippy::too_many_arguments)]
#[tauri::command]
#[specta::specta]
pub async fn create_file(
    directory: String,
    filename: String,
    frontmatter: Option<IndexMap<String, Value>>,
    raw_frontmatter: String,
    content: String,
    imports: String,
    schema: FrontmatterSchema,
    project_root: String,
) -> Result<String, String> {
    // Validate directory is within project
    let validated_dir = validate_project_path(&directory, &project_root)?;

    // `filename` may include folders (`<name>/index.md` for folder-per-entry
    // collections), which are created, but never `..`
    if Path::new(&filename)
        .components()
        .any(|c| !matches!(c, std::path::Component::Normal(_)))
    {
        return Err(format!("Invalid file name: {filename}"));
    }
    let path = validated_dir.join(&filename);
    if let Some(parent) = path.parent() {
        // Checked first, so a symlink to outside the project can't have a
        // folder created through it
        let parent = validate_project_path(parent, &project_root)?;
        std::fs::create_dir_all(parent).map_err(|e| format!("Failed to create folder: {e}"))?;
    }

    // Double-check the final path is still within project bounds
    let final_path_str = path.to_string_lossy().to_string();
    let validated_final_path = validate_project_path(&final_path_str, &project_root)?;

    let block = match frontmatter {
        Some(values) => {
            let reorder = raw_frontmatter.is_empty();
            write_block(&raw_frontmatter, &values, &schema, reorder)?
        }
        None => raw_frontmatter,
    };
    let content = assemble(&block, &imports, &content);
    // Created only if nothing's there, checked and created in one step, so a
    // file written since can never be replaced
    let mut file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&validated_final_path)
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => "File already exists".to_string(),
            _ => format!("Failed to create file: {e}"),
        })?;
    if let Err(e) = std::io::Write::write_all(&mut file, content.as_bytes()) {
        let _ = std::fs::remove_file(&validated_final_path);
        return Err(format!("Failed to create file: {e}"));
    }

    Ok(normalize_path_for_serialization(&validated_final_path))
}

#[tauri::command]
#[specta::specta]
/// Moves a file in the project to the Trash, or with `permanent`, removes it
pub async fn delete_file(
    file_path: String,
    project_root: String,
    permanent: bool,
) -> Result<(), String> {
    let path = validate_project_path(&file_path, &project_root)?;
    // Trashing can be slow, on a slow volume say, so it's kept off the async workers
    run_blocking(move || {
        if permanent {
            std::fs::remove_file(&path).map_err(|e| format!("Failed to delete file: {e}"))?;
            log::info!("Astro Editor [FILES] Deleted {}", path.display());
        } else {
            move_to_trash(&path).map_err(|e| format!("Failed to move file to the Trash: {e}"))?;
            log::info!(
                "Astro Editor [FILES] Moved to the Trash: {}",
                path.display()
            );
        }
        Ok(())
    })
    .await
}

/// On macOS the `trash` crate asks Finder by default, which needs Automation
/// permission; `NSFileManager` doesn't, and is faster
fn move_to_trash(path: &Path) -> Result<(), trash::Error> {
    #[cfg(target_os = "macos")]
    {
        use trash::macos::{DeleteMethod, TrashContextExtMacos};
        let mut context = trash::TrashContext::new();
        context.set_delete_method(DeleteMethod::NsFileManager);
        context.delete(path)
    }
    #[cfg(not(target_os = "macos"))]
    trash::delete(path)
}

#[tauri::command]
#[specta::specta]
pub async fn rename_file(
    old_path: String,
    new_path: String,
    project_root: String,
) -> Result<(), String> {
    let validated_old_path = validate_project_path(&old_path, &project_root)?;
    // The folder is validated rather than the whole path, because resolving a
    // path that exists gives its case on disk, which would undo a change of case
    let new_path = Path::new(&new_path);
    let (Some(folder), Some(name)) = (new_path.parent(), new_path.file_name()) else {
        return Err("Invalid file path".to_string());
    };
    let validated_new_path = validate_project_path(folder, &project_root)?.join(name);
    rename_without_replacing(&validated_old_path, &validated_new_path)
}

/// Renames a file or folder, refusing if something already has the new name,
/// unless it's the same file under a name that differs only in case
pub fn rename_without_replacing(from: &Path, to: &Path) -> Result<(), String> {
    if to.symlink_metadata().is_ok() && !is_same_file(from, to) {
        let name = to.file_name().unwrap_or_default().to_string_lossy();
        return Err(format!("There's already a file named \"{name}\""));
    }
    std::fs::rename(from, to).map_err(|e| format!("Failed to rename file: {e}"))
}

#[cfg(unix)]
fn is_same_file(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (a.symlink_metadata(), b.symlink_metadata()) {
        (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn is_same_file(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}

/// Convert a string to kebab case
/// A file name without its extension in kebab case: lowercase, with spaces,
/// underscores and dots as single hyphens and anything else non-alphanumeric
/// dropped. Dots count as separators because the extension is already gone
/// (`my.photo copy` → `my-photo-copy`).
fn to_kebab_case(name_without_ext: &str) -> String {
    name_without_ext
        .to_lowercase()
        .replace([' ', '_', '.'], "-")
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '-')
        .collect::<String>()
        .split('-')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-")
}

/// A file copied into the project for an entry
#[derive(Debug, Clone, PartialEq, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CopiedAsset {
    /// The path to write in the entry: relative to it, or from the project
    /// root with a leading `/`, as the project's settings say
    pub reference: String,
    /// Where it was copied, absolute, with symlinks resolved (as git reports
    /// paths)
    pub path: String,
}

/// Copies a file into the collection's assets folder (see `add_to_assets`),
/// named after the date and the file. A HEIC photo is converted to JPEG on the
/// way (see `heic`).
#[tauri::command]
#[specta::specta]
pub async fn copy_file_to_assets(
    source_path: String,
    project_path: String,
    collection: String,
    assets_directory: String,
    current_file_path: String,
    use_relative_paths: bool,
) -> Result<CopiedAsset, String> {
    let source = PathBuf::from(&source_path);
    let file_name = source
        .file_name()
        .ok_or("Invalid source file path")?
        .to_string_lossy()
        .to_string();
    let destination = AssetDestination {
        project_path,
        collection,
        assets_directory,
        current_file_path,
        use_relative_paths,
    };

    // Copying a large file, or converting a photo, can take a while
    run_blocking(move || {
        if heic::is_heic(&source) {
            let jpeg_name = Path::new(&file_name).with_extension("jpg");
            return add_to_assets(&destination, &jpeg_name.to_string_lossy(), |dest| {
                heic::convert_to_jpeg(&source, dest)
            });
        }
        add_to_assets(&destination, &file_name, |dest| {
            std::fs::copy(&source, dest)
                .map(|_| ())
                .map_err(|e| format!("Failed to copy file content: {e}"))
        })
    })
    .await
}

/// Saves a pasted image, given its bytes (as base64) and the name it came with,
/// into the collection's assets as `copy_file_to_assets` copies a file,
/// converting a HEIC to JPEG. Base64, because a byte array goes through IPC's
/// JSON as a list of numbers, about fifteen times slower, and tauri-specta
/// can't type a command that takes a raw body.
#[tauri::command]
#[specta::specta]
pub async fn save_image_to_assets(
    base64_data: String,
    file_name: String,
    destination: AssetDestination,
) -> Result<CopiedAsset, String> {
    use base64::Engine;

    run_blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&base64_data)
            .map_err(|e| format!("Couldn't read the pasted image: {e}"))?;
        let write = |dest: &Path| {
            std::fs::write(dest, &bytes).map_err(|e| format!("Failed to save the image: {e}"))
        };
        if heic::is_heic(Path::new(&file_name)) {
            let jpeg_name = Path::new(&file_name).with_extension("jpg");
            // Written as it came, then converted where it is
            return add_to_assets(&destination, &jpeg_name.to_string_lossy(), |dest| {
                write(dest)?;
                heic::convert_to_jpeg(dest, dest)
            });
        }
        add_to_assets(&destination, &file_name, write)
    })
    .await
}

/// Where a file added for an entry goes, and how the entry refers to it
#[derive(Debug, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AssetDestination {
    project_path: String,
    collection: String,
    /// The collection's assets folder, relative to the project, or to the entry
    /// if it starts with `./` or `../`
    assets_directory: String,
    /// The entry it's for
    current_file_path: String,
    /// Refer to it relative to the entry, or from the project root
    use_relative_paths: bool,
}

/// Whether an assets folder is relative to the entry, like `./` or `../images`,
/// rather than to the project. `.` alone is the project's root, which the folder
/// picker gives. The frontend's `isRelativeToEntry` matches it.
fn is_relative_to_entry(assets_directory: &str) -> bool {
    assets_directory.starts_with("./") || assets_directory.starts_with("../")
}

/// File types a loader could read as entries. Starlight's reads all of these
const ENTRY_EXTENSIONS: [&str; 7] = ["md", "mdx", "markdown", "mdown", "mkdn", "mkd", "mdwn"];

fn is_markdown(file_name: &str) -> bool {
    Path::new(file_name).extension().is_some_and(|ext| {
        ENTRY_EXTENSIONS
            .iter()
            .any(|markdown| ext.eq_ignore_ascii_case(markdown))
    })
}

/// Adds a file named after `file_name` to `<assets>/<collection>/` in the
/// project, or to the assets folder itself when that's relative to the entry:
/// `YYYY-MM-DD-<kebab-case name>.<ext>`, with `-1`, `-2`… if that's taken.
/// The name is claimed by creating the file empty, then `fill` writes it; if
/// that fails, the empty file is removed again.
fn add_to_assets(
    destination: &AssetDestination,
    file_name: &str,
    fill: impl Fn(&Path) -> Result<(), String>,
) -> Result<CopiedAsset, String> {
    use std::fs;

    let AssetDestination {
        project_path,
        collection,
        assets_directory,
        current_file_path,
        use_relative_paths,
    } = destination;

    // Validate project path
    let validated_project_root =
        dunce::canonicalize(project_path).map_err(|_| "Invalid project root".to_string())?;

    let assets_dir = if !is_relative_to_entry(assets_directory) {
        validated_project_root
            .join(assets_directory)
            .join(collection)
    } else if is_markdown(file_name) {
        // Beside the entry it could become an entry itself
        validated_project_root.join(ASSETS_DIR).join(collection)
    } else {
        let entry_dir = Path::new(current_file_path)
            .parent()
            .ok_or("Invalid current file path")?;
        dunce::canonicalize(entry_dir)
            .map_err(|_| "Invalid current file path".to_string())?
            .join(assets_directory)
    };

    // Checked before it's created, so an assets setting like `../../../shared`
    // can't create folders outside the project. It may not exist yet, so
    // `validate_project_path` can't check it
    let assets_dir = normalize(&assets_dir);
    if !assets_dir.starts_with(&validated_project_root) {
        return Err("File outside project directory".to_string());
    }

    fs::create_dir_all(&assets_dir)
        .map_err(|e| format!("Failed to create assets directory: {e}"))?;

    // Extract extension
    let original_extension = Path::new(file_name)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("");
    let extension = original_extension.to_lowercase();

    // Create the base filename with date prefix
    let date_prefix = Local::now().format("%Y-%m-%d").to_string();
    let name_without_ext = file_name.trim_end_matches(&format!(".{original_extension}"));
    let kebab_name = to_kebab_case(name_without_ext);

    // Build the new filename
    let mut base_name = format!("{date_prefix}-{kebab_name}");
    if !extension.is_empty() {
        base_name.push('.');
        base_name.push_str(&extension);
    }

    // Atomically find available filename and copy file
    // This prevents TOCTOU race conditions where multiple simultaneous calls
    // could all check existence and decide to use the same filename
    let mut final_path = assets_dir.join(&base_name);
    let mut counter = 1;
    const MAX_ATTEMPTS: u32 = 100;

    let validated_final_path = loop {
        // Validate the candidate path is within project bounds
        let final_path_str = final_path.to_string_lossy().to_string();
        let validated_path = validate_project_path(&final_path_str, project_path)?;

        // Try to create the destination file atomically using create_new()
        // This fails if the file already exists, preventing race conditions
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&validated_path)
        {
            Ok(_) => {
                // The name is ours; write over the empty file, and remove it
                // again if that fails
                if let Err(e) = fill(&validated_path) {
                    let _ = fs::remove_file(&validated_path);
                    return Err(e);
                }
                break validated_path;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                // File exists, try with counter suffix
                if counter > MAX_ATTEMPTS {
                    return Err(format!(
                        "Could not find available filename after {MAX_ATTEMPTS} attempts"
                    ));
                }

                let name_with_counter = if extension.is_empty() {
                    format!("{date_prefix}-{kebab_name}-{counter}")
                } else {
                    format!("{date_prefix}-{kebab_name}-{counter}.{extension}")
                };
                final_path = assets_dir.join(name_with_counter);
                counter += 1; // Increment for next iteration
            }
            Err(e) => {
                // Other error (permissions, disk full, etc.)
                return Err(format!("Failed to create file: {e}"));
            }
        }
    };

    // Get the path relative to project root
    let project_relative_path = validated_final_path
        .strip_prefix(&validated_project_root)
        .map_err(|_| "Failed to create relative path")?
        .to_string_lossy()
        .to_string();

    // Convert to appropriate path style based on setting
    let reference = if *use_relative_paths {
        calculate_relative_path(current_file_path, project_path, &project_relative_path)?
    } else {
        // From the project root, starting with `/` (the absolute image paths setting)
        format!("/{}", project_relative_path.replace('\\', "/"))
    };

    Ok(CopiedAsset {
        reference,
        path: normalize_path_for_serialization(&validated_final_path),
    })
}

#[tauri::command]
#[specta::specta]
pub async fn parse_markdown_content(
    file_path: String,
    project_root: String,
) -> Result<MarkdownContent, String> {
    let validated_path = validate_project_path(&file_path, &project_root)?;
    let content = read_entry(&validated_path).map_err(|e| format!("Failed to read file: {e}"))?;

    Ok(parse_frontmatter(&content, is_mdx(&validated_path)))
}

/// What saving a file did
#[derive(Debug, PartialEq, serde::Serialize, specta::Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Saved {
    /// Written. `frontmatter` is the frontmatter block written, so the
    /// frontend can tell its own writes from changes made outside the app,
    /// and `content` is the body as it reads back. That isn't the body
    /// written when it starts with what reads as an MDX import or a
    /// frontmatter block
    Written {
        frontmatter: String,
        content: String,
    },
    /// Not written, since the body changed on disk: this is the body there now
    ChangedOnDisk { content: String },
}

/// Saves a file from its parts. `raw_frontmatter` is a frontmatter block as
/// read (`MarkdownContent::raw_frontmatter`), written back as it is unless
/// `frontmatter` holds edited values, which are spliced into it, with the
/// keys put in schema order if `reorder_frontmatter` (the project setting).
/// `disk_content` is the body the editor last read from or wrote to the file:
/// if the body there is anything else, nothing is written (see `write_entry`)
// A command's arguments are its IPC payload, so there's no struct to gather
// them in that wouldn't just be this list
#[allow(clippy::too_many_arguments)]
#[tauri::command]
#[specta::specta]
pub async fn save_markdown_content(
    file_path: String,
    frontmatter: Option<IndexMap<String, Value>>,
    raw_frontmatter: String,
    content: String,
    disk_content: String,
    imports: String,
    schema: FrontmatterSchema,
    reorder_frontmatter: bool,
    project_root: String,
) -> Result<Saved, String> {
    let validated_path = validate_project_path(&file_path, &project_root)?;

    let block = match frontmatter {
        Some(values) => write_block(&raw_frontmatter, &values, &schema, reorder_frontmatter)?,
        None => raw_frontmatter,
    };

    let text = assemble(&block, &imports, &content);
    let changed = write_entry(&validated_path, &text, &disk_content)
        .map_err(|e| format!("Failed to write file: {e}"))?;
    Ok(match changed {
        Some(content) => Saved::ChangedOnDisk { content },
        None => Saved::Written {
            content: parse_frontmatter(&text, is_mdx(&validated_path)).content,
            frontmatter: block,
        },
    })
}

#[tauri::command]
#[specta::specta]
pub async fn save_recovery_data(app: tauri::AppHandle, data: Value) -> Result<(), String> {
    let recovery_dir = app
        .path()
        .resolve("recovery", BaseDirectory::AppLocalData)
        .map_err(|e| format!("Failed to resolve recovery directory: {e}"))?;
    let timestamp = Local::now().format("%Y%m%d-%H%M%S").to_string();
    write_recovery_files(&recovery_dir, &timestamp, &data)
}

/// Writes unsaved work into `recovery_dir`, creating it if need be:
/// `{timestamp}-{fileName}.recovery.json` with all of `data`, and
/// `.recovery.md` with just its `editorContent`, which a writer can open
fn write_recovery_files(recovery_dir: &Path, timestamp: &str, data: &Value) -> Result<(), String> {
    let filename = data
        .get("fileName")
        .and_then(|v| v.as_str())
        .unwrap_or("untitled");

    std::fs::create_dir_all(recovery_dir)
        .map_err(|e| format!("Failed to create recovery directory: {e}"))?;

    // Save JSON file with complete state
    let json_filename = format!("{timestamp}-{filename}.recovery.json");
    let json_path = recovery_dir.join(&json_filename);
    let json_content = serde_json::to_string_pretty(&data)
        .map_err(|e| format!("Failed to serialize recovery data: {e}"))?;

    std::fs::write(&json_path, json_content)
        .map_err(|e| format!("Failed to write recovery JSON: {e}"))?;

    // Save Markdown file with just the content
    let md_filename = format!("{timestamp}-{filename}.recovery.md");
    let md_path = recovery_dir.join(&md_filename);
    let md_content = data
        .get("editorContent")
        .and_then(|v| v.as_str())
        .unwrap_or("");

    std::fs::write(&md_path, md_content)
        .map_err(|e| format!("Failed to write recovery Markdown: {e}"))?;

    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn save_crash_report(app: tauri::AppHandle, report: Value) -> Result<(), String> {
    let timestamp = Local::now().format("%Y%m%d-%H%M%S").to_string();

    // Create crash-reports directory
    let crash_dir = app
        .path()
        .resolve("crash-reports", BaseDirectory::AppLocalData)
        .map_err(|e| format!("Failed to resolve crash reports directory: {e}"))?;

    std::fs::create_dir_all(&crash_dir)
        .map_err(|e| format!("Failed to create crash reports directory: {e}"))?;

    // Save crash report
    let filename = format!("{timestamp}-crash.json");
    let file_path = crash_dir.join(&filename);
    let content = serde_json::to_string_pretty(&report)
        .map_err(|e| format!("Failed to serialize crash report: {e}"))?;

    std::fs::write(&file_path, content)
        .map_err(|e| format!("Failed to write crash report: {e}"))?;

    Ok(())
}

/// Checks if a file path is within the project directory
///
/// # Arguments
/// * `file_path` - The absolute path to check
/// * `project_path` - The absolute path to the project root
///
/// # Returns
/// True if the file is within the project, false otherwise
#[tauri::command]
#[specta::specta]
pub async fn is_path_in_project(file_path: String, project_path: String) -> bool {
    let file = Path::new(&file_path);
    let project = Path::new(&project_path);

    dunce::canonicalize(file)
        .ok()
        .and_then(|f| dunce::canonicalize(project).ok().map(|p| f.starts_with(p)))
        .unwrap_or(false)
}

/// The path to write in `current_file_path` for the file at `file_path`: relative
/// to the current file's folder when `use_relative_paths`, otherwise from the
/// project root, starting with `/`. An error if the file isn't in the project.
#[tauri::command]
#[specta::specta]
pub async fn get_relative_path(
    file_path: String,
    project_path: String,
    current_file_path: String,
    use_relative_paths: bool,
) -> Result<String, String> {
    let file = dunce::canonicalize(&file_path).map_err(|e| format!("Invalid file path: {e}"))?;
    let project =
        dunce::canonicalize(&project_path).map_err(|e| format!("Invalid project path: {e}"))?;

    let project_relative_path = file
        .strip_prefix(&project)
        .map(|p| p.to_string_lossy().to_string())
        .map_err(|_| "Path not in project".to_string())?;

    // Convert to appropriate path style based on setting
    let final_path = if use_relative_paths {
        calculate_relative_path(&current_file_path, &project_path, &project_relative_path)?
    } else {
        // From the project root, starting with `/` (the absolute image paths setting)
        format!("/{}", project_relative_path.replace('\\', "/"))
    };

    Ok(final_path)
}

/// Resolves an image path from markdown to an absolute filesystem path
///
/// Handles both absolute paths (starting with /) and relative paths (starting with ./ or ../)
/// For absolute paths: treats them as relative to project root
/// For relative paths: resolves relative to the current file's directory
///
/// # Arguments
/// * `image_path` - The image path from markdown (e.g., "/src/assets/image.png" or "./image.png")
/// * `project_root` - The absolute path to the project root directory
/// * `current_file_path` - Optional absolute path to the current file being edited
///
/// # Returns
/// The validated absolute filesystem path that can be used with convertFileSrc
#[tauri::command]
#[specta::specta]
pub async fn resolve_image_path(
    image_path: String,
    project_root: String,
    current_file_path: Option<String>,
) -> Result<String, String> {
    let project_root_path = Path::new(&project_root);

    // Determine the absolute path based on the image path format
    let absolute_path = if image_path.starts_with('/') {
        // Absolute path from project root - strip leading slash and join with project root
        let relative_path = image_path.trim_start_matches('/');
        project_root_path.join(relative_path)
    } else if image_path.starts_with("./") || image_path.starts_with("../") {
        // Relative path - need current file path to resolve
        let current_file = current_file_path
            .ok_or_else(|| "Cannot resolve relative path without current file path".to_string())?;
        let current_file_path = Path::new(&current_file);
        let current_dir = current_file_path
            .parent()
            .ok_or_else(|| "Invalid current file path".to_string())?;
        current_dir.join(&image_path)
    } else {
        // Ambiguous path (no leading / or ./) - try as absolute from project root first
        project_root_path.join(&image_path)
    };

    // Validate the path is within project bounds and exists. The asset protocol scope
    // in `tauri.conf.json` is `**`, because projects can live anywhere on disk, so this
    // check is the only thing keeping image lookups (and the `asset:` URLs built from
    // them) inside the project.
    let validated_path =
        validate_project_path(absolute_path.to_string_lossy().as_ref(), &project_root)?;

    // Check if file exists
    if !validated_path.exists() {
        return Err(format!(
            "Image file not found: {}",
            validated_path.display()
        ));
    }

    // Return the absolute path as a string
    Ok(validated_path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::Path;

    #[test]
    fn recovery_files_hold_the_unsaved_work() {
        let dir = tempfile::TempDir::new().unwrap();
        let recovery_dir = dir.path().join("recovery");
        let data = serde_json::json!({
            "fileName": "post.md",
            "originalFilePath": "/site/src/content/blog/post.md",
            "editorContent": "Unsaved words.\n",
            "frontmatter": { "title": "Post" },
        });

        write_recovery_files(&recovery_dir, "20261203-120000", &data).unwrap();

        let read = |name: &str| fs::read_to_string(recovery_dir.join(name)).unwrap();
        assert_eq!(
            read("20261203-120000-post.md.recovery.md"),
            "Unsaved words.\n"
        );
        let json: Value =
            serde_json::from_str(&read("20261203-120000-post.md.recovery.json")).unwrap();
        assert_eq!(json, data);
        assert_eq!(fs::read_dir(&recovery_dir).unwrap().count(), 2);
    }

    #[test]
    fn reading_an_entry_never_sees_a_save_half_done() {
        let dir = tempfile::TempDir::new().unwrap();
        let path = dir.path().join("entry.md");
        let texts = ["a".repeat(1 << 20), "b".repeat(1 << 20)];
        fs::write(&path, &texts[0]).unwrap();
        std::thread::scope(|scope| {
            scope.spawn(|| {
                // Each write over the text the last one wrote
                for i in 0..50 {
                    let changed = write_entry(&path, &texts[(i + 1) % 2], &texts[i % 2]);
                    assert_eq!(changed.unwrap(), None);
                }
            });
            for _ in 0..200 {
                let read = read_entry(&path).unwrap();
                assert!(texts.contains(&read), "read {} bytes", read.len());
            }
        });
    }

    /// A project folder beside a file that exists outside it, `outside.md`.
    /// Returns the temp folder (keep it alive), the project, and that file
    fn project_beside_a_file() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let project = dir.path().join("project");
        fs::create_dir_all(&project).unwrap();
        let outside = dir.path().join("outside.md");
        fs::write(&outside, "Not the project's").unwrap();
        (dir, project, outside)
    }

    fn string(path: &Path) -> String {
        path.to_string_lossy().to_string()
    }

    #[tokio::test]
    async fn read_file_refuses_a_file_outside_the_project() {
        let (_dir, project, _) = project_beside_a_file();

        let result = read_file(string(&project.join("../outside.md")), string(&project)).await;

        assert_eq!(result, Err("File outside project directory".to_string()));
    }

    #[tokio::test]
    async fn creating_a_file_never_replaces_one() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::write(root.join("taken.md"), "Written first").unwrap();

        let result = create_file(
            root.to_string_lossy().to_string(),
            "taken.md".to_string(),
            None,
            String::new(),
            "Written second".to_string(),
            String::new(),
            FrontmatterSchema::default(),
            root.to_string_lossy().to_string(),
        )
        .await;

        assert_eq!(result, Err("File already exists".to_string()));
        assert_eq!(
            fs::read_to_string(root.join("taken.md")).unwrap(),
            "Written first"
        );
    }

    #[tokio::test]
    async fn creates_a_file_with_its_frontmatter_in_schema_order() {
        let dir = tempfile::tempdir().unwrap();
        let project_root = dir.path().to_string_lossy().to_string();
        // Keys arrive sorted, as they do over IPC, with the order alongside
        let frontmatter: IndexMap<String, Value> = serde_json::from_value(serde_json::json!({
            "title": "Say \"hi\": now",
            "pubDate": "2026-11-10",
            "sponsor": { "name": "Acme" },
            "tags": [],
            "featured": false,
        }))
        .unwrap();
        let schema = FrontmatterSchema {
            fields: ["title", "pubDate", "sponsor.name", "tags", "featured"]
                .map(String::from)
                .to_vec(),
            date_fields: vec!["pubDate".to_string()],
        };

        let path = create_file(
            project_root.clone(),
            "new.md".to_string(),
            Some(frontmatter.clone()),
            String::new(),
            String::new(),
            String::new(),
            schema,
            project_root.clone(),
        )
        .await
        .unwrap();

        // In schema order, with the date unquoted so Astro reads it as a date
        let written = fs::read_to_string(&path).unwrap();
        assert_eq!(
            written,
            "---\ntitle: \"Say \\\"hi\\\": now\"\npubDate: 2026-11-10\nsponsor:\n  name: Acme\ntags: []\nfeatured: false\n---\n"
        );
        let parsed = parse_frontmatter(&written, false);
        assert_eq!(parsed.frontmatter, frontmatter);
        assert_eq!(parsed.content, "");
        let expected = dunce::canonicalize(dir.path()).unwrap().join("new.md");
        assert_eq!(path, normalize_path_for_serialization(&expected));

        // Without frontmatter, the content is written as given
        let path = create_file(
            project_root.clone(),
            "plain.md".to_string(),
            None,
            String::new(),
            "# New File\n\nThis is a newly created file.".to_string(),
            String::new(),
            FrontmatterSchema::default(),
            project_root,
        )
        .await
        .unwrap();
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "# New File\n\nThis is a newly created file."
        );
    }

    /// Creates `new.mdx` from `template`, split as the frontend gets it, with
    /// its values changed by `edit`
    async fn create_from_template(
        template: &str,
        edit: impl FnOnce(&mut IndexMap<String, Value>),
    ) -> String {
        let dir = tempfile::tempdir().unwrap();
        let project_root = dir.path().to_string_lossy().to_string();
        let parts = parse_frontmatter(template, true);
        let mut values = parts.frontmatter.clone();
        edit(&mut values);
        let schema = FrontmatterSchema {
            fields: ["title", "pubDate", "draft", "rating"]
                .map(String::from)
                .to_vec(),
            date_fields: vec!["pubDate".to_string()],
        };
        let path = create_file(
            project_root.clone(),
            "new.mdx".to_string(),
            Some(values),
            parts.raw_frontmatter,
            parts.content,
            parts.imports,
            schema,
            project_root,
        )
        .await
        .unwrap();
        fs::read_to_string(path).unwrap()
    }

    #[tokio::test]
    async fn test_create_file_from_template() {
        let template = "---\n# A book review\ntitle: Book Title\npubDate: 2024-01-01\nrating: 3 # out of 5\nextra: kept\n---\n\nimport Callout from '../Callout.astro'\n\n## Summary\n\n## What I thought\n";
        let written = create_from_template(template, |values| {
            values.insert("title".into(), "New Review".into());
            values.insert("pubDate".into(), "2026-11-27".into());
            values.insert("draft".into(), false.into());
        })
        .await;

        // The template's comments, order, unknown keys, imports and body are
        // kept, and a new key goes where the schema puts it
        assert_eq!(
            written,
            "---\n# A book review\ntitle: New Review\npubDate: 2026-11-27\ndraft: false\nrating: 3 # out of 5\nextra: kept\n---\n\nimport Callout from '../Callout.astro'\n\n## Summary\n\n## What I thought\n"
        );
    }

    #[tokio::test]
    async fn test_create_file_from_template_that_cant_be_read() {
        // Its values aren't known, so it's copied as it is
        let template = "---\ntitle: [oops\n---\n\nBody\n";
        let written = create_from_template(template, |values| {
            values.insert("title".into(), "New Review".into());
        })
        .await;
        assert_eq!(written, template);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn creates_an_entrys_folder_but_never_through_a_symlink_out_of_the_project() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let project_root = root.join("project");
        let content_dir = project_root.join("content");
        let outside = root.join("outside");
        fs::create_dir_all(&content_dir).unwrap();
        fs::create_dir_all(&outside).unwrap();
        std::os::unix::fs::symlink(&outside, content_dir.join("linked")).unwrap();

        let create = |filename: &str| {
            create_file(
                content_dir.to_string_lossy().to_string(),
                filename.to_string(),
                None,
                String::new(),
                String::new(),
                String::new(),
                FrontmatterSchema::default(),
                project_root.to_string_lossy().to_string(),
            )
        };

        let created = create("post/index.md").await.unwrap();
        let real_content_dir = dunce::canonicalize(&content_dir).unwrap();
        assert_eq!(
            created,
            normalize_path_for_serialization(&real_content_dir.join("post/index.md"))
        );

        let result = create("linked/post/index.md").await;
        assert_eq!(result, Err("File outside project directory".to_string()));
        assert!(!outside.join("post").exists());
    }

    #[tokio::test]
    async fn create_file_refuses_a_folder_outside_the_project() {
        let (dir, project, _) = project_beside_a_file();

        let result = create_file(
            string(&project.join("..")),
            "new.md".to_string(),
            None,
            String::new(),
            "Written outside".to_string(),
            String::new(),
            FrontmatterSchema::default(),
            string(&project),
        )
        .await;

        assert_eq!(result, Err("File outside project directory".to_string()));
        assert!(!dir.path().join("new.md").exists());
    }

    #[tokio::test]
    async fn deletes_a_file_permanently_when_asked() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("entry.md");
        fs::write(&file, "content to delete").unwrap();

        delete_file(string(&file), string(dir.path()), true)
            .await
            .unwrap();

        assert!(!file.exists());
    }

    #[tokio::test]
    async fn delete_file_refuses_a_file_outside_the_project() {
        let (_dir, project, outside) = project_beside_a_file();

        // Permanently, so a broken guard can't touch the real Trash
        let result = delete_file(
            string(&project.join("../outside.md")),
            string(&project),
            true,
        )
        .await;

        assert_eq!(result, Err("File outside project directory".to_string()));
        assert!(outside.exists());
    }

    #[tokio::test]
    async fn saves_a_file_from_its_parts_and_returns_the_block_written() {
        // (file, as read, as saved, block returned), after the frontmatter
        // is edited to `title: Updated Title` and `draft: true`
        let cases = [
            (
                "post.md",
                "# Test Article\n\nThis is the article content.",
                "---\ntitle: Updated Title\ndraft: true\n---\n\n# Test Article\n\nThis is the article content.",
                "---\ntitle: Updated Title\ndraft: true\n---",
            ),
            (
                "post.mdx",
                "---\ntitle: Original Title\ndraft: false\n---\n\nimport { Component } from './Component'\nimport { AnotherComponent } from './AnotherComponent'\n\n# Content\n\nThis is the main content.",
                "---\ntitle: Updated Title\ndraft: true\n---\n\nimport { Component } from './Component'\nimport { AnotherComponent } from './AnotherComponent'\n\n# Content\n\nThis is the main content.",
                "---\ntitle: Updated Title\ndraft: true\n---",
            ),
        ];
        let frontmatter: IndexMap<String, Value> = serde_json::from_value(serde_json::json!({
            "title": "Updated Title",
            "draft": true,
        }))
        .unwrap();
        for (name, original, saved, block) in cases {
            let dir = tempfile::tempdir().unwrap();
            let file = dir.path().join(name);
            fs::write(&file, original).unwrap();

            // As the editor saves after a frontmatter edit: the imports and
            // body come separately, from the parsed file
            let parsed = parse_frontmatter(original, is_mdx(&file));
            let written = save_markdown_content(
                string(&file),
                Some(frontmatter.clone()),
                parsed.raw_frontmatter,
                parsed.content.clone(),
                parsed.content,
                parsed.imports,
                FrontmatterSchema::default(),
                false,
                string(dir.path()),
            )
            .await
            .unwrap();

            assert_eq!(fs::read_to_string(&file).unwrap(), saved, "{name}");
            assert_eq!(
                written,
                Saved::Written {
                    frontmatter: block.to_string(),
                    content: parse_frontmatter(saved, is_mdx(&file)).content,
                },
                "{name}"
            );
        }
    }

    #[tokio::test]
    async fn saves_only_over_the_body_the_editor_last_had() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("post.md");
        let save = |body: &str, disk_content: &str| {
            save_markdown_content(
                string(&file),
                None,
                "---\ntitle: Post\n---".to_string(),
                body.to_string(),
                disk_content.to_string(),
                String::new(),
                FrontmatterSchema::default(),
                false,
                string(dir.path()),
            )
        };

        // A file that's gone is written
        assert!(matches!(
            save("Mine.\n", "Before.\n").await.unwrap(),
            Saved::Written { .. }
        ));

        // Changed on disk since: nothing is written, and the body there comes back
        fs::write(&file, "---\ntitle: Elsewhere\n---\n\nTheirs.\n").unwrap();
        assert_eq!(
            save("Mine again.\n", "Mine.\n").await.unwrap(),
            Saved::ChangedOnDisk {
                content: "Theirs.\n".to_string()
            }
        );
        assert!(fs::read_to_string(&file).unwrap().ends_with("Theirs.\n"));

        // Only the body counts: the frontmatter changed there too, and is
        // written over, as the editor holds it
        assert!(matches!(
            save("Mine and theirs.\n", "Theirs.\n").await.unwrap(),
            Saved::Written { .. }
        ));
        assert_eq!(
            fs::read_to_string(&file).unwrap(),
            "---\ntitle: Post\n---\n\nMine and theirs.\n"
        );
    }

    #[tokio::test]
    async fn returns_the_body_as_it_reads_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("post.mdx");
        // An import typed at the top of the body reads back as an import
        let saved = save_markdown_content(
            string(&file),
            None,
            "---\ntitle: Post\n---".to_string(),
            "import A from './A.astro'\n\nWords.\n".to_string(),
            String::new(),
            String::new(),
            FrontmatterSchema::default(),
            false,
            string(dir.path()),
        )
        .await
        .unwrap();
        assert_eq!(
            saved,
            Saved::Written {
                frontmatter: "---\ntitle: Post\n---".to_string(),
                content: "Words.\n".to_string(),
            }
        );
    }

    #[test]
    fn kebab_cases_file_names() {
        let cases = [
            ("My Image", "my-image"),
            ("some_file_name", "some-file-name"),
            ("UPPERCASE", "uppercase"),
            ("already-kebab-case", "already-kebab-case"),
            ("file with   spaces", "file-with-spaces"),
            ("file___with___underscores", "file-with-underscores"),
            // Dots in the name aren't an extension: it's already been removed
            (
                "mdx-builder-imports.C8C_tUAK_gNwzF copy",
                "mdx-builder-imports-c8c-tuak-gnwzf-copy",
            ),
        ];
        for (name, expected) in cases {
            assert_eq!(to_kebab_case(name), expected, "{name:?}");
        }
    }

    #[tokio::test]
    async fn rename_file_never_replaces_another_file() {
        let project = tempfile::TempDir::new().unwrap();
        let root = dunce::canonicalize(project.path()).unwrap();
        fs::write(root.join("a.md"), "a").unwrap();
        fs::write(root.join("b.md"), "b").unwrap();
        let path = |name: &str| root.join(name).to_string_lossy().to_string();
        let project_root = root.to_string_lossy().to_string();

        let result = rename_file(path("a.md"), path("b.md"), project_root.clone()).await;
        assert!(result.is_err());
        assert_eq!(fs::read_to_string(root.join("b.md")).unwrap(), "b");

        rename_file(path("a.md"), path("A.md"), project_root)
            .await
            .unwrap();
        let names: Vec<String> = fs::read_dir(&root)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert!(names.contains(&"A.md".to_string()));
    }

    #[tokio::test]
    async fn copies_a_file_into_the_collections_assets_named_after_the_date_and_file() {
        // Every dot, space and underscore before the extension becomes a hyphen
        let cases = [
            ("Test Image.png", "test-image.png"),
            ("Screen.Shot_2 copy.PNG", "screen-shot-2-copy.png"),
        ];
        for (name, copied_name) in cases {
            let source_dir = tempfile::TempDir::new().unwrap();
            let project_dir = tempfile::TempDir::new().unwrap();
            let source = source_dir.path().join(name);
            fs::write(&source, b"fake image data").unwrap();

            let copied = copy_to_new_project(&source, project_dir.path())
                .await
                .unwrap();

            let date = Local::now().format("%Y-%m-%d");
            let reference = format!("/src/assets/blog/{date}-{copied_name}");
            // Its real path: macOS's temp folder is behind a symlink
            let path = dunce::canonicalize(project_dir.path())
                .unwrap()
                .join(reference.trim_start_matches('/'));
            assert_eq!(
                copied,
                CopiedAsset {
                    reference,
                    path: normalize_path_for_serialization(&path),
                },
                "{name}"
            );
            assert_eq!(fs::read(&path).unwrap(), b"fake image data", "{name}");
        }
    }

    #[tokio::test]
    async fn never_replaces_an_asset_and_numbers_the_new_one() {
        let source_dir = tempfile::TempDir::new().unwrap();
        let project_dir = tempfile::TempDir::new().unwrap();
        let date = Local::now().format("%Y-%m-%d");
        let assets_dir = project_dir.path().join("src/assets/blog");
        fs::create_dir_all(&assets_dir).unwrap();
        let existing = assets_dir.join(format!("{date}-test-file.md"));
        fs::write(&existing, b"existing").unwrap();
        let source = source_dir.path().join("Test File.md");
        fs::write(&source, b"new content").unwrap();

        let copied = copy_to_new_project(&source, project_dir.path())
            .await
            .unwrap();

        assert_eq!(
            copied.reference,
            format!("/src/assets/blog/{date}-test-file-1.md")
        );
        assert_eq!(fs::read(&existing).unwrap(), b"existing");
        assert_eq!(fs::read(&copied.path).unwrap(), b"new content");
    }

    #[tokio::test]
    async fn copy_file_to_assets_refuses_folders_outside_the_project() {
        let root = tempfile::TempDir::new().unwrap();
        let project = root.path().join("site");
        fs::create_dir_all(&project).unwrap();
        let image = root.path().join("photo.png");
        fs::write(&image, b"png").unwrap();

        let result = copy_file_to_assets(
            image.to_string_lossy().to_string(),
            project.to_string_lossy().to_string(),
            "blog".to_string(),
            "../shared".to_string(),
            project.join("post.md").to_string_lossy().to_string(),
            true,
        )
        .await;

        assert!(result.is_err());
        assert!(!root.path().join("shared").exists());
    }

    /// Copies `source` into a new project's `blog` assets, referred to from
    /// the project root
    async fn copy_to_new_project(source: &Path, project: &Path) -> Result<CopiedAsset, String> {
        copy_file_to_assets(
            source.to_string_lossy().to_string(),
            project.to_string_lossy().to_string(),
            "blog".to_string(),
            "src/assets".to_string(),
            project
                .join("src/content/blog/post.md")
                .to_string_lossy()
                .to_string(),
            false,
        )
        .await
    }

    #[tokio::test]
    async fn a_heic_that_cant_be_converted_leaves_nothing_behind() {
        let source_dir = tempfile::TempDir::new().unwrap();
        let project_dir = tempfile::TempDir::new().unwrap();
        let source = source_dir.path().join("IMG_1234.HEIC");
        fs::write(&source, b"not an image").unwrap();

        assert!(copy_to_new_project(&source, project_dir.path())
            .await
            .is_err());
        let assets = project_dir.path().join("src/assets/blog");
        assert_eq!(fs::read_dir(assets).unwrap().count(), 0);
    }

    // See `heic::tests::converts_a_heic_photo`
    #[cfg(target_os = "macos")]
    #[tokio::test]
    #[ignore = "needs macOS's HEVC decoder"]
    async fn a_heic_photo_is_added_as_a_jpeg() {
        let source_dir = tempfile::TempDir::new().unwrap();
        let project_dir = tempfile::TempDir::new().unwrap();
        let source = source_dir.path().join("IMG_1234.HEIC");
        fs::copy(
            crate::test_support::test_data().join("images/photo.heic"),
            &source,
        )
        .unwrap();

        let copied = copy_to_new_project(&source, project_dir.path())
            .await
            .unwrap();
        assert!(
            copied.reference.ends_with("-img-1234.jpg"),
            "{}",
            copied.reference
        );
        assert_eq!(fs::read(&copied.path).unwrap()[..3], [0xFF, 0xD8, 0xFF]);
    }

    fn destination_in(project: &Path) -> AssetDestination {
        AssetDestination {
            project_path: project.to_string_lossy().to_string(),
            collection: "blog".to_string(),
            assets_directory: "src/assets".to_string(),
            current_file_path: project
                .join("src/content/blog/post.md")
                .to_string_lossy()
                .to_string(),
            use_relative_paths: true,
        }
    }

    /// Adds `name` for the entry `src/content/blog/trip/index.md`, with
    /// `assets_directory` as the setting
    async fn add_for_trip(
        project: &Path,
        assets_directory: &str,
        name: &str,
    ) -> Result<CopiedAsset, String> {
        let entry_dir = project.join("src/content/blog/trip");
        fs::create_dir_all(&entry_dir).unwrap();
        save_image_to_assets(
            "cG5n".to_string(), // "png"
            name.to_string(),
            AssetDestination {
                assets_directory: assets_directory.to_string(),
                current_file_path: string(&entry_dir.join("index.md")),
                ..destination_in(project)
            },
        )
        .await
    }

    #[tokio::test]
    async fn an_assets_folder_can_be_relative_to_the_entry() {
        let project_dir = tempfile::TempDir::new().unwrap();
        let root = dunce::canonicalize(project_dir.path()).unwrap();
        let date = Local::now().format("%Y-%m-%d");
        let blog = "src/content/blog";
        let cases = [
            // The project's root, as the folder picker gives it
            (".", "photo.png", "../../../../blog/", "blog".to_string()),
            ("./", "photo.png", "./", format!("{blog}/trip")),
            (
                "./images",
                "photo.png",
                "./images/",
                format!("{blog}/trip/images"),
            ),
            (
                "../images",
                "photo.png",
                "../images/",
                format!("{blog}/images"),
            ),
            // Would be entries of their own there
            (
                "./",
                "notes.MD",
                "../../../assets/blog/",
                "src/assets/blog".to_string(),
            ),
            (
                "./",
                "notes.markdown",
                "../../../assets/blog/",
                "src/assets/blog".to_string(),
            ),
        ];
        for (setting, name, reference, folder) in cases {
            let added = add_for_trip(&root, setting, name).await.unwrap();
            let file = format!("{date}-{}", name.to_lowercase());
            assert_eq!(added.reference, format!("{reference}{file}"), "{setting}");
            assert!(root.join(folder).join(file).is_file(), "{setting}");
        }
    }

    #[tokio::test]
    async fn an_assets_folder_relative_to_the_entry_stays_in_the_project() {
        let root = tempfile::TempDir::new().unwrap();
        let project = root.path().join("site");
        fs::create_dir_all(&project).unwrap();

        let result = add_for_trip(&project, "../../../../../shared", "photo.png").await;
        assert_eq!(result.unwrap_err(), "File outside project directory");
        assert!(!root.path().join("shared").exists());
    }

    #[tokio::test]
    async fn saves_a_pasted_image_as_a_file_would_be_copied() {
        let project_dir = tempfile::TempDir::new().unwrap();
        let saved = save_image_to_assets(
            "cG5nIGJ5dGVz".to_string(), // "png bytes"
            "Screenshot 2026-11-26 at 20.15.02.png".to_string(),
            destination_in(project_dir.path()),
        )
        .await
        .unwrap();

        assert!(
            saved.reference.starts_with("../../assets/blog/")
                && saved
                    .reference
                    .ends_with("-screenshot-2026-11-26-at-20-15-02.png"),
            "{}",
            saved.reference
        );
        assert_eq!(fs::read(&saved.path).unwrap(), b"png bytes");
    }

    // See `heic::tests::converts_a_heic_photo`
    #[cfg(target_os = "macos")]
    #[tokio::test]
    #[ignore = "needs macOS's HEVC decoder"]
    async fn a_pasted_heic_is_saved_as_a_jpeg() {
        let project_dir = tempfile::TempDir::new().unwrap();
        use base64::Engine;
        let heic = fs::read(crate::test_support::test_data().join("images/photo.heic")).unwrap();
        let saved = save_image_to_assets(
            base64::engine::general_purpose::STANDARD.encode(heic),
            "Photo From iPhone.HEIC".to_string(),
            destination_in(project_dir.path()),
        )
        .await
        .unwrap();

        assert!(
            saved.reference.ends_with("-photo-from-iphone.jpg"),
            "{}",
            saved.reference
        );
        assert_eq!(fs::read(&saved.path).unwrap()[..3], [0xFF, 0xD8, 0xFF]);
    }
}
