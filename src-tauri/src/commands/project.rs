use crate::collections;
use crate::commands::files::rename_without_replacing;
use crate::commands::run_blocking;
use crate::content_config::pattern::{EntryPattern, MARKDOWN_EXTENSIONS};
use crate::content_config::{self, Loader};
use crate::data_store::{self, StoredLocation};
use crate::events::{RustToast, ToastKind};
use crate::models::collection::ProjectScan;
use crate::models::preferences::{FileType, SkippedFiles};
use crate::models::{Collection, DirectoryInfo, FileEntry};
use crate::preferences::Preferences;
use crate::utils::{normalize_path_for_serialization, validate_project_path};
use indexmap::IndexMap;
use log::{debug, info, warn};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use tauri_plugin_dialog::DialogExt;
use tauri_specta::Event as _;

#[derive(Debug, Clone, Serialize, Deserialize, Type)]
pub struct DirectoryScanResult {
    pub subdirectories: Vec<DirectoryInfo>,
    pub files: Vec<FileEntry>,
}

/// Send a toast notification to the frontend
pub(crate) fn send_toast_notification(
    app: &tauri::AppHandle,
    kind: ToastKind,
    message: &str,
    description: Option<&str>,
) -> Result<(), tauri::Error> {
    RustToast {
        kind,
        message: message.to_string(),
        description: description.map(|s| s.to_string()),
    }
    .emit(app)
}

/// Folders a project can't be opened in, on one platform: system folders,
/// and folders that hold credentials. Each ends in `/`, which prevents false
/// positives like `c:/windowsupdate`
struct BlockedFolders {
    /// Blocked wherever a path starts with one
    paths: &'static [&'static str],
    /// Blocked under the home folder
    in_home: &'static [&'static str],
    /// Compare ignoring case, as Windows paths are (the patterns are lowercase)
    ignore_case: bool,
}

const UNIX_BLOCKED: BlockedFolders = BlockedFolders {
    paths: &[
        "/System/",
        "/usr/",
        "/etc/",
        "/bin/",
        "/sbin/",
        "/Library/Frameworks/",
        "/Library/Extensions/",
        "/Library/Keychains/",
        "/.ssh/",
        "/.aws/",
        "/.docker/",
    ],
    in_home: &["Library/Keychains/", ".ssh/", ".aws/", ".docker/"],
    ignore_case: false,
};

const WINDOWS_BLOCKED: BlockedFolders = BlockedFolders {
    paths: &[
        "c:/windows/",
        "c:/program files/",
        "c:/program files (x86)/",
        "c:/programdata/",
        "c:/users/default/",
        "c:/users/public/",
        "c:/recovery/",
        "c:/$recycle.bin/",
    ],
    in_home: &[
        ".ssh/",
        ".aws/",
        ".docker/",
        "appdata/local/microsoft/",
        "appdata/roaming/microsoft/",
    ],
    ignore_case: true,
};

/// Check if a directory path is in the blocked/dangerous list
fn is_blocked_directory(path: &Path) -> bool {
    let blocked = if cfg!(target_os = "windows") {
        &WINDOWS_BLOCKED
    } else {
        &UNIX_BLOCKED
    };
    let home = std::env::home_dir().map(|home| home.to_string_lossy().to_string());
    is_blocked(&path.to_string_lossy(), home.as_deref(), blocked)
}

/// Whether `path` is in or under one of `blocked`'s folders, given the home
/// folder. Paths may use `/` or `\`
fn is_blocked(path: &str, home: Option<&str>, blocked: &BlockedFolders) -> bool {
    let normalize = |path: &str| {
        let path = path.replace('\\', "/");
        if blocked.ignore_case {
            path.to_lowercase()
        } else {
            path
        }
    };
    // With a trailing slash, so the folder itself matches its pattern
    let mut path = normalize(path);
    if !path.ends_with('/') {
        path.push('/');
    }

    blocked
        .paths
        .iter()
        .any(|pattern| path.starts_with(pattern))
        || home.map(normalize).is_some_and(|home| {
            blocked
                .in_home
                .iter()
                .any(|pattern| path.starts_with(&format!("{home}/{pattern}")))
        })
}

/// The folder picked in the native dialog, with `/` on Windows too, or none if
/// it was cancelled. Blocked folders are refused with a toast.
#[tauri::command]
#[specta::specta]
pub async fn select_project_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    // The dialog reports back through a callback, which the channel turns
    // into something to await
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .set_title("Select Astro Project Folder")
        .pick_folder(move |folder| {
            let _ = tx.send(folder);
        });
    let picked = rx
        .await
        .map_err(|e| format!("Folder dialog closed unexpectedly: {e}"))?;

    match picked {
        Some(folder) => {
            let folder_path = folder
                .into_path()
                .map_err(|e| format!("Invalid folder path: {e}"))?;
            let folder_path = folder_path.as_path();

            // Check if the selected directory is in a blocked location
            if is_blocked_directory(folder_path) {
                let path_str = folder_path.to_string_lossy();
                warn!("User attempted to open project in blocked directory: {path_str}");

                // Send toast notification to user
                let _ = send_toast_notification(
                    &app,
                    ToastKind::Error,
                    "Cannot open project in this directory",
                    Some("This directory is restricted for security reasons. Please choose a different location."),
                );

                return Err(format!(
                    "Cannot open project in restricted directory: {path_str}"
                ));
            }

            Ok(Some(normalize_path_for_serialization(folder_path)))
        }
        None => Ok(None),
    }
}

/// The project's collections, resolved with its stored settings
#[tauri::command]
#[specta::specta]
pub async fn scan_project(
    app: tauri::AppHandle,
    project_path: String,
) -> Result<ProjectScan, String> {
    info!("Astro Editor [PROJECT_SCAN] Scanning project at path: {project_path}");
    run_blocking(move || {
        let project = canonical_project(&project_path)?;
        let preferences = Preferences::from_app(&app)?;
        let settings = preferences.project_settings_for_path(&project);
        let global = preferences.global_settings();
        Ok(collections::scan_project(&project, &settings, &global))
    })
    .await
}

fn canonical_project(project_path: &str) -> Result<PathBuf, String> {
    dunce::canonicalize(project_path).map_err(|e| format!("Invalid project path: {e}"))
}

/// A `file()` collection's entries, read from its JSON or YAML file as
/// reference targets. A collection with another loader works too when Astro's
/// data store says all its entries came from one such file.
#[tauri::command]
#[specta::specta]
pub async fn load_file_based_collection(
    project_path: String,
    collection_name: String,
) -> Result<Vec<FileEntry>, String> {
    debug!("Astro Editor [FILE_COLLECTION] Loading file-based collection: {collection_name}");

    let project = canonical_project(&project_path)?;
    let config_path = content_config::find_config(&project)
        .ok_or_else(|| "The project has no content config".to_string())?;
    let source =
        std::fs::read_to_string(&config_path).map_err(|e| format!("Failed to read config: {e}"))?;
    let collections = content_config::parse_config(&source, &config_path, &project)?;

    let file_path = collections
        .collections
        .into_iter()
        .find_map(|collection| match collection.loader {
            Loader::Data { file: Some(file) } if collection.name == collection_name => {
                Some(project.join(file))
            }
            _ => None,
        })
        // A loader AE can't read whose entries all came from one data file
        .or_else(|| {
            let store = data_store::read(&project);
            match data_store::location(store.get(&collection_name)?, &project)? {
                StoredLocation::Data(path) if path.is_file() => Some(path),
                _ => None,
            }
        })
        .ok_or_else(|| {
            format!("File-based collection '{collection_name}' not found in content.config")
        })?;

    debug!(
        "Astro Editor [FILE_COLLECTION] Found file path: {}",
        file_path.display()
    );

    validate_project_path(&file_path, &project)?;
    let content = std::fs::read_to_string(&file_path)
        .map_err(|e| format!("Failed to read collection file: {e}"))?;
    let data: serde_json::Value = match file_path.extension().and_then(|e| e.to_str()) {
        Some("json") => {
            serde_json::from_str(&content).map_err(|e| format!("Failed to parse JSON: {e}"))?
        }
        Some("yml" | "yaml") => {
            crate::yaml::value(&content).map_err(|e| format!("Failed to parse YAML: {e}"))?
        }
        _ => {
            return Err(format!(
                "Can't read {}: only JSON and YAML files are supported",
                file_path.display()
            ))
        }
    };

    let collection_root = file_path.parent().unwrap_or(&file_path).to_path_buf();
    let files = file_collection_entries(data)?
        .into_iter()
        .map(|(id, values)| {
            let mut file_entry = FileEntry::new(
                file_path.clone(),
                collection_name.clone(),
                collection_root.clone(),
            )
            .with_frontmatter(values);
            file_entry.id = format!("{collection_name}/{id}");
            file_entry
        })
        .collect::<Vec<_>>();

    debug!(
        "Astro Editor [FILE_COLLECTION] Loaded {} items from {}",
        files.len(),
        collection_name
    );

    Ok(files)
}

/// A data entry's fields, shown to the entry picker as frontmatter
type Fields = IndexMap<String, serde_json::Value>;

/// The ids and values of a `file()` collection's entries, read from its parsed
/// data as Astro's `file()` loader reads them: an array of items whose id is
/// their `id` or `slug` (items with neither are skipped), or an object keyed
/// by id (ignoring a top-level `$schema`). A value that isn't an object gives
/// an entry with no fields, which can still be picked by its id.
fn file_collection_entries(data: serde_json::Value) -> Result<Vec<(String, Fields)>, String> {
    use serde_json::Value;

    let fields = |value: Value| match value {
        Value::Object(map) => map.into_iter().collect(),
        _ => IndexMap::new(),
    };
    let id_of = |item: &serde_json::Map<String, Value>| {
        let id = item
            .get("id")
            .filter(|v| !v.is_null())
            .or_else(|| item.get("slug"))?;
        match id {
            Value::String(s) if !s.is_empty() => Some(s.clone()),
            Value::Number(n) => Some(n.to_string()),
            _ => None,
        }
    };

    match data {
        Value::Array(items) => Ok(items
            .into_iter()
            .filter_map(|item| {
                let id = id_of(item.as_object()?)?;
                Some((id, fields(item)))
            })
            .collect()),
        Value::Object(entries) => Ok(entries
            .into_iter()
            .filter(|(key, value)| !(key == "$schema" && value.is_string()))
            .map(|(id, value)| (id, fields(value)))
            .collect()),
        _ => Err("The collection's file must hold an array or an object".to_string()),
    }
}

/// A collection folder's subfolders and Markdown files (not recursive). Files
/// the collection's pattern leaves out are skipped, or marked as not entries if
/// the collection shows them dimmed, and so are folders with nothing to show.
#[tauri::command]
#[specta::specta]
pub async fn scan_directory(
    directory_path: String,
    collection: Collection,
    project_path: String,
) -> Result<DirectoryScanResult, String> {
    validate_project_path(&directory_path, &project_path)?;
    let dir_path = PathBuf::from(&directory_path);
    run_blocking(move || {
        if !dir_path.is_dir() {
            return Err(format!("Not a directory: {}", dir_path.display()));
        }

        let listing = CollectionListing::new(&collection);
        let mut subdirectories = Vec::new();
        let mut files = Vec::new();

        for entry in
            std::fs::read_dir(&dir_path).map_err(|e| format!("Failed to read directory: {e}"))?
        {
            let entry = entry.map_err(|e| format!("Failed to read directory entry: {e}"))?;
            let path = entry.path();
            let file_type = entry
                .file_type()
                .map_err(|e| format!("Failed to read metadata: {e}"))?;
            if file_type.is_symlink() || is_ignored_name(&path) {
                continue;
            }

            if file_type.is_dir() {
                if listing.has_visible_files(&path) {
                    if let Ok(dir_info) = DirectoryInfo::new(path, &collection.path) {
                        subdirectories.push(dir_info);
                    }
                }
            } else if let Some(file_entry) = listing.file_entry(&path, true) {
                files.push(file_entry);
            }
        }

        Ok(DirectoryScanResult {
            subdirectories,
            files,
        })
    })
    .await
}

/// How many entries a collection has, in all its folders
#[tauri::command]
#[specta::specta]
pub async fn count_collection_files_recursive(
    collection: Collection,
    project_path: String,
) -> Result<u32, String> {
    validate_project_path(&collection.path, &project_path)?;
    run_blocking(move || {
        let listing = CollectionListing::new(&collection);
        let mut count = 0;
        walk_markdown(&collection.path, &mut |path| {
            if listing.is_entry(path) {
                count += 1;
            }
            false
        });
        Ok(count)
    })
    .await
}

/// Every entry in a collection, in all its folders, for the reference pickers and
/// the Content Finder. Files the pattern leaves out aren't entries, so they're
/// never included, whatever the collection's skipped files setting.
#[tauri::command]
#[specta::specta]
pub async fn scan_collection_files_recursive(
    collection: Collection,
    project_path: String,
) -> Result<Vec<FileEntry>, String> {
    validate_project_path(&collection.path, &project_path)?;
    run_blocking(move || {
        let listing = CollectionListing::new(&collection);
        let mut files = Vec::new();
        walk_markdown(&collection.path, &mut |path| {
            // Checked before reading the file, which skipped files aren't worth
            if listing.is_entry(path) {
                files.extend(listing.file_entry(path, true));
            }
            false
        });
        Ok(files)
    })
    .await
}

/// A free name, relative to `directory`, for a new file the collection's pattern
/// includes: `<stem>.<ext>`, or `<stem>/index.<ext>` for folder-per-entry
/// patterns, with `-1`, `-2`… added on a clash (see `free_entry`). `None` when no
/// name in `directory` would match, so a new file would be left out of the
/// collection.
#[tauri::command]
#[specta::specta]
pub async fn new_file_name(
    directory: String,
    collection: Collection,
    stem: String,
    project_path: String,
) -> Result<Option<String>, String> {
    validate_project_path(&directory, &project_path)?;
    let directory = PathBuf::from(directory);
    if !directory.is_dir() {
        return Err(format!("There's no folder at {}", directory.display()));
    }
    let extension = match collection.settings.new_file_type.value {
        FileType::Md => "md",
        FileType::Mdx => "mdx",
    };
    run_blocking(move || {
        let listing = CollectionListing::new(&collection);
        let file = free_entry(&listing, &directory, &stem, None, &|name| {
            vec![
                directory.join(format!("{name}.{extension}")),
                directory.join(name).join(format!("index.{extension}")),
            ]
        })?;
        Ok(file.and_then(|file| {
            let relative = file.strip_prefix(&directory).ok()?;
            Some(relative.to_string_lossy().replace('\\', "/"))
        }))
    })
    .await
}

/// The template new files in the collection start from, if it has one:
/// `.astro-editor/template.md` or `.astro-editor/template.mdx` in its folder,
/// preferring the one in its new file type.
///
/// It's in a dot folder because no common loader pattern reaches into one:
/// Astro's glob loader leaves `*` and `**` out of dot folders, but a negated
/// class like `[^_]*`, which Starlight and Astro's docs use, matches a dotfile
/// itself.
#[tauri::command]
#[specta::specta]
pub async fn new_file_template(
    collection: Collection,
    project_path: String,
) -> Result<Option<String>, String> {
    let folder = validate_project_path(&collection.path, &project_path)?;
    let extensions = match collection.settings.new_file_type.value {
        FileType::Md => ["md", "mdx"],
        FileType::Mdx => ["mdx", "md"],
    };
    Ok(extensions
        .iter()
        .map(|extension| folder.join(format!(".astro-editor/template.{extension}")))
        .find(|path| path.is_file())
        .map(|path| normalize_path_for_serialization(&path)))
}

/// Renames an entry's file to `stem`, or the first free name after it (`-1`,
/// `-2`…, as for new files), in the same folder and keeping its extension. Only
/// the file is renamed, never a folder. Returns the file's new path, its path
/// unchanged if it already has that name, or `None` if no such name would match
/// the collection's pattern. Never replaces anything.
///
/// `index` files are refused: Astro names them by their folder, so renaming one
/// would change its id, and in a folder-per-entry collection take it out of the
/// collection.
#[tauri::command]
#[specta::specta]
pub async fn rename_entry(
    file_path: String,
    collection: Collection,
    stem: String,
    project_root: String,
) -> Result<Option<String>, String> {
    let file = validate_project_path(&file_path, &project_root)?;
    run_blocking(move || {
        let Some(directory) = file.parent() else {
            return Err("Invalid file path".to_string());
        };
        if file.file_stem().is_some_and(|stem| stem == "index") {
            return Err(INDEX_FILES_KEEP_THEIR_NAME.to_string());
        }
        let extension = file.extension().unwrap_or_default().to_string_lossy();

        let listing = CollectionListing::new(&collection);
        let found = free_entry(&listing, directory, &stem, Some(&file), &|name| {
            vec![directory.join(format!("{name}.{extension}"))]
        })?;
        let Some(new_file) = found else {
            return Ok(None);
        };
        if new_file != file {
            rename_without_replacing(&file, &new_file)?;
        }
        Ok(Some(normalize_path_for_serialization(&new_file)))
    })
    .await
}

const INDEX_FILES_KEEP_THEIR_NAME: &str =
    "Files named index take their name from their folder, so Astro Editor doesn't rename them.";

/// The entry file for the first of `<stem>`, `<stem>-1`, `<stem>-2`… that's free
/// in `directory`: the first of the paths `shapes` gives for the name that the
/// collection's pattern includes. `None` if none of them is.
///
/// A name is taken, ignoring case as macOS does, by anything in the folder with
/// that name, hidden files included; by a Markdown file with it before the
/// extension (`post.mdx` takes `post`, as Astro would give both the id `post`);
/// or by an entry elsewhere in the collection with it as its `slug`. `renaming`,
/// the file being renamed, takes nothing.
fn free_entry(
    listing: &CollectionListing,
    directory: &Path,
    stem: &str,
    renaming: Option<&Path>,
    shapes: &dyn Fn(&str) -> Vec<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    if stem.is_empty() || stem.starts_with('.') || stem.contains(['/', '\\']) {
        return Err(format!("\"{stem}\" isn't a file name"));
    }
    let is_renaming = |path: &Path| renaming == Some(path);

    let mut taken = HashSet::new();
    for entry in std::fs::read_dir(directory)
        .map_err(|e| format!("Failed to read directory: {e}"))?
        .filter_map(|entry| entry.ok())
    {
        let path = entry.path();
        if is_renaming(&path) {
            continue;
        }
        if is_markdown(&path) {
            if let Some(stem) = path.file_stem() {
                taken.insert(stem.to_string_lossy().to_lowercase());
            }
        }
        taken.insert(entry.file_name().to_string_lossy().to_lowercase());
    }

    let mut slugs = HashSet::new();
    walk_markdown(&listing.collection.path, &mut |path| {
        if listing.is_entry(path) && !is_renaming(path) {
            slugs.extend(slug_of(path));
        }
        false
    });

    for attempt in 0..1000 {
        let name = match attempt {
            0 => stem.to_string(),
            n => format!("{stem}-{n}"),
        };
        let Some(file) = shapes(&name)
            .into_iter()
            .find(|file| listing.is_entry(file))
        else {
            return Ok(None);
        };
        let clashes = taken.contains(&name.to_lowercase())
            || entry_id(&listing.collection.base, &file).is_some_and(|id| slugs.contains(&id));
        if !clashes {
            return Ok(Some(file));
        }
    }
    Err("Couldn't find a free file name".to_string())
}

/// The `slug` in a file's frontmatter, lowercased, which Astro uses as the
/// entry's id. Most entries have none, and parsing the YAML is most of the
/// cost of reading one, so it's only parsed when the text mentions `slug`.
fn slug_of(path: &Path) -> Option<String> {
    let content = std::fs::read_to_string(path).ok()?;
    let yaml = crate::frontmatter::frontmatter_yaml(&content)?;
    if !yaml.contains("slug") {
        return None;
    }
    crate::yaml::mapping(&yaml)
        .ok()?
        .get("slug")?
        .as_str()
        .map(str::to_lowercase)
}

/// The id Astro gives the entry at `file`, lowercased: its path from the
/// collection's base, without the extension or a final `/index`
fn entry_id(base: &Path, file: &Path) -> Option<String> {
    let relative = file.strip_prefix(base).ok()?.with_extension("");
    let id = relative.to_string_lossy().replace('\\', "/").to_lowercase();
    Some(id.strip_suffix("/index").map(str::to_string).unwrap_or(id))
}

/// Lists a collection's files: which are entries, and which to show
struct CollectionListing<'a> {
    collection: &'a Collection,
    pattern: EntryPattern,
    show_skipped: bool,
}

impl<'a> CollectionListing<'a> {
    fn new(collection: &'a Collection) -> Self {
        Self {
            collection,
            pattern: collections::entry_pattern(collection),
            show_skipped: collection.settings.skipped_files.value == SkippedFiles::Dim,
        }
    }

    /// Whether a Markdown file under the collection matches its pattern
    fn is_entry(&self, path: &Path) -> bool {
        path.strip_prefix(&self.collection.base)
            .ok()
            .map(|relative| relative.to_string_lossy().replace('\\', "/"))
            .is_some_and(|relative| self.pattern.is_match(&relative))
    }

    /// The file's entry, if it's a Markdown file the list shows. With
    /// `frontmatter`, its frontmatter is read for the sidebar.
    fn file_entry(&self, path: &Path, frontmatter: bool) -> Option<FileEntry> {
        if !is_markdown(path) {
            return None;
        }
        let is_entry = self.is_entry(path);
        if !is_entry && !self.show_skipped {
            return None;
        }
        let mut entry = FileEntry::new(
            path.to_path_buf(),
            self.collection.name.clone(),
            self.collection.base.clone(),
        );
        entry.is_entry = is_entry;
        if frontmatter {
            if let Ok(content) = std::fs::read_to_string(path) {
                if let Ok(values) = crate::frontmatter::frontmatter_values(&content) {
                    entry = entry.with_frontmatter(values);
                }
            }
        }
        Some(entry)
    }

    /// Whether a folder holds any file the list would show, at any depth
    fn has_visible_files(&self, dir: &Path) -> bool {
        walk_markdown(dir, &mut |path| self.show_skipped || self.is_entry(path))
    }
}

/// Calls `visit` with every Markdown file under `dir`, skipping symlinks and
/// ignored folders, until it returns true. Returns whether it did.
fn walk_markdown(dir: &Path, visit: &mut dyn FnMut(&Path) -> bool) -> bool {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.filter_map(|entry| entry.ok()) {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_symlink() || is_ignored_name(&path) {
            continue;
        }
        let found = if file_type.is_dir() {
            walk_markdown(&path, visit)
        } else {
            is_markdown(&path) && visit(&path)
        };
        if found {
            return true;
        }
    }
    false
}

/// Hidden files and folders, and `node_modules`, are never content
fn is_ignored_name(path: &Path) -> bool {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    name.starts_with('.') || name == "node_modules"
}

fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| MARKDOWN_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

/// Resolves an absolute file path to a `FileEntry` within the given project, if the
/// file is a Markdown/MDX file in one of the project's collections.
///
/// Used by the deep-link handler (`astro-editor://open?path=...`). `file_path` is
/// untrusted input, so we canonicalize and verify it lives inside `project_path`
/// before touching collections, guarding against `../` traversal.
///
/// Returns `Ok(None)` when the path is valid and inside the project but isn't a
/// Markdown file in a collection (the caller opens the project and shows a
/// "couldn't find that file" toast).
#[tauri::command]
#[specta::specta]
pub async fn resolve_file_entry(
    app: tauri::AppHandle,
    file_path: String,
    project_path: String,
) -> Result<Option<FileEntry>, String> {
    run_blocking(move || {
        let project = canonical_project(&project_path)?;
        let preferences = Preferences::from_app(&app)?;
        let scan = collections::scan_project(
            &project,
            &preferences.project_settings_for_path(&project),
            &preferences.global_settings(),
        );
        resolve_file_in_scan(&file_path, &project, &scan)
    })
    .await
}

fn resolve_file_in_scan(
    file_path: &str,
    project: &Path,
    scan: &ProjectScan,
) -> Result<Option<FileEntry>, String> {
    // A missing file resolves to None (not an error)
    let Ok(file_canon) = dunce::canonicalize(file_path) else {
        return Ok(None);
    };

    // Security: the file must live inside the project root
    if !file_canon.starts_with(project) {
        return Err("File is not inside the project".to_string());
    }

    if !is_markdown(&file_canon) {
        return Ok(None);
    }

    // The collection whose pattern matches the file, preferring the most specific
    // base. Failing that, one whose folder holds it, if it shows skipped files.
    let containing = |collection: &&Collection| {
        collection.is_browsable() && file_canon.starts_with(&collection.path)
    };
    let mut candidates: Vec<&Collection> = scan.collections.iter().filter(containing).collect();
    candidates.sort_by_key(|collection| std::cmp::Reverse(collection.base.as_os_str().len()));

    let entry = candidates
        .iter()
        .find_map(|collection| {
            CollectionListing::new(collection)
                .file_entry(&file_canon, false)
                .filter(|entry| entry.is_entry)
        })
        .or_else(|| {
            candidates.iter().find_map(|collection| {
                CollectionListing::new(collection).file_entry(&file_canon, false)
            })
        });
    Ok(entry)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::Site;
    use std::path::PathBuf;

    fn entry_ids(data: serde_json::Value) -> Vec<String> {
        file_collection_entries(data)
            .unwrap()
            .into_iter()
            .map(|(id, _)| id)
            .collect()
    }

    #[test]
    fn reads_file_collection_arrays_by_id_or_slug() {
        let data = serde_json::json!([
            { "id": "jane", "name": "Jane" },
            { "slug": "john" },
            { "id": 7 },
            { "id": null, "slug": "sam" },
            { "name": "No id, skipped as Astro does" },
            "not an object",
        ]);
        assert_eq!(entry_ids(data.clone()), ["jane", "john", "7", "sam"]);

        let entries = file_collection_entries(data).unwrap();
        assert_eq!(entries[0].1["name"], "Jane");
    }

    #[test]
    fn reads_file_collection_objects_keyed_by_id() {
        let data = serde_json::json!({
            "$schema": "./authors.schema.json",
            "jane": { "name": "Jane" },
            "en": "English",
        });
        // In the file's order
        let entries = file_collection_entries(data).unwrap();
        let ids: Vec<_> = entries.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(ids, ["jane", "en"]);
        assert_eq!(entries[0].1["name"], "Jane");
        assert!(entries[1].1.is_empty());

        assert!(file_collection_entries(serde_json::json!("text")).is_err());
    }

    #[tokio::test]
    async fn loads_a_yaml_file_collection() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("src/data")).unwrap();
        std::fs::write(
            root.join("src/content.config.ts"),
            "import { defineCollection } from 'astro:content';\nimport { file } from 'astro/loaders';\nconst authors = defineCollection({ loader: file('src/data/authors.yaml') });\nexport const collections = { authors };\n",
        )
        .unwrap();
        std::fs::write(
            root.join("src/data/authors.yaml"),
            "jane:\n  name: Jane Doe\njohn:\n  name: John\n",
        )
        .unwrap();

        let entries =
            load_file_based_collection(root.to_string_lossy().to_string(), "authors".to_string())
                .await
                .unwrap();

        let ids: Vec<_> = entries.iter().map(|e| e.id.as_str()).collect();
        assert_eq!(ids, ["authors/jane", "authors/john"]);
        assert_eq!(entries[0].frontmatter.as_ref().unwrap()["name"], "Jane Doe");
    }

    #[test]
    fn blocks_unix_system_and_credential_folders() {
        let cases = [
            ("/System/Library", true),
            ("/usr", true),
            ("/usr/bin", true),
            ("/etc/passwd", true),
            ("/bin/bash", true),
            ("/sbin/mount", true),
            ("/Library/Frameworks/Python.framework", true),
            ("/Library/Extensions/SomeKext", true),
            ("/Library/Keychains/System.keychain", true),
            ("/.ssh/id_rsa", true),
            ("/.aws/credentials", true),
            ("/.docker/config.json", true),
            ("/Users/danny/.ssh", true),
            ("/Users/danny/Library/Keychains/login.keychain-db", true),
            (r"/System\Library", true),
            ("/Users/danny/projects", false),
            ("/Users/danny/projects/astro-site", false),
            ("/Users/danny/Desktop/myproject", false),
            ("/home/user/development", false),
            ("/tmp/astro-project", false),
            (r"/Users\danny\projects", false),
        ];
        for (path, blocked) in cases {
            assert_eq!(
                is_blocked(path, Some("/Users/danny"), &UNIX_BLOCKED),
                blocked,
                "{path}"
            );
        }
    }

    #[test]
    fn blocks_windows_system_and_credential_folders_ignoring_case() {
        let cases = [
            (r"C:\Windows\System32", true),
            ("c:/windows/system32", true),
            (r"C:\WINDOWS\System32", true),
            (r"c:\windows\system32", true),
            (r"C:\Program Files\App", true),
            (r"C:\PROGRAM FILES\App", true),
            (r"C:\ProgramData\Config", true),
            (r"C:\Users\danny\AppData\Local\Microsoft\Credentials", true),
            (r"C:\Users\danny\AppData\Roaming\Microsoft\Windows", true),
            (r"C:\Users\danny\projects", false),
            (r"C:\Users\danny\projects\astro-site", false),
            (r"C:\Users\danny\Documents\Code", false),
            (r"D:\Development\astro-site", false),
            (r"C:\WindowsUpdate", false),
            (r"C:\Program Files Custom\App", false),
            (r"C:\Users\danny\AppData\Local\MicrosoftEdge", false),
            (
                r"C:\Users\danny\AppData\Local\MicrosoftEdge\User Data",
                false,
            ),
        ];
        for (path, blocked) in cases {
            assert_eq!(
                is_blocked(path, Some(r"C:\Users\danny"), &WINDOWS_BLOCKED),
                blocked,
                "{path}"
            );
        }
    }

    fn resolve(file_path: &Path, project: &Path) -> Result<Option<FileEntry>, String> {
        let project = canonical_project(&project.to_string_lossy())?;
        let scan = collections::scan_project(&project, &Default::default(), &Default::default());
        resolve_file_in_scan(&file_path.to_string_lossy(), &project, &scan)
    }

    /// A project holding the Markdown file `src/content/<relative>`, and the
    /// file's absolute path
    fn make_project_with_file(relative: &str) -> (Site, PathBuf) {
        let relative = format!("src/content/{relative}");
        let site = Site::new("").file(&relative, "# Hello\n");
        let file_path = site.path(&relative);
        (site, file_path)
    }

    #[test]
    fn resolves_a_file_to_its_collection_entry() {
        // (file under `src/content`, name, extension, id)
        let cases = [
            ("blog/post.md", "post", "md", "blog/post"),
            (
                "blog/2024/january/post.mdx",
                "post",
                "mdx",
                "blog/2024/january/post",
            ),
        ];
        for (file, name, extension, id) in cases {
            let (site, path) = make_project_with_file(file);
            let entry = resolve(&path, &site.root()).unwrap().unwrap();
            assert_eq!(
                (
                    entry.collection.as_str(),
                    entry.name.as_str(),
                    entry.extension.as_str(),
                    entry.id.as_str()
                ),
                ("blog", name, extension, id),
                "{file}"
            );
        }
    }

    #[test]
    fn resolves_overlapping_collections_to_the_most_specific_one() {
        let (temp, post) = make_project_with_file("blog/post.md");
        let draft = temp.root().join("src/content/blog/draft.mdx");
        let about = temp.root().join("src/content/about.md");
        std::fs::write(&draft, "# Draft\n").unwrap();
        std::fs::write(&about, "# About\n").unwrap();
        std::fs::write(
            temp.root().join("src/content.config.ts"),
            r#"export const collections = {
                pages: defineCollection({ loader: glob({ base: 'src/content', pattern: '**/*.{md,mdx}' }) }),
                blog: defineCollection({ loader: glob({ base: 'src/content/blog', pattern: '*.md' }) }),
            };"#,
        )
        .unwrap();

        let collection = |file: &PathBuf| {
            resolve(file, &temp.root())
                .unwrap()
                .expect("expected the file to resolve")
                .collection
        };
        assert_eq!(collection(&post), "blog");
        assert_eq!(collection(&about), "pages");
        // Not one of blog's entries, so it's the collection whose pattern takes it
        assert_eq!(collection(&draft), "pages");
    }

    #[test]
    fn refuses_to_resolve_a_file_outside_the_project() {
        let dir = tempfile::TempDir::new().unwrap();
        let project = dir.path().join("project");
        std::fs::create_dir_all(&project).unwrap();
        std::fs::write(dir.path().join("secret.md"), "secret").unwrap();
        let other = tempfile::TempDir::new().unwrap();
        std::fs::write(other.path().join("secret.md"), "secret").unwrap();

        for file in [other.path().join("secret.md"), project.join("../secret.md")] {
            assert_eq!(
                resolve(&file, &project).map(|entry| entry.map(|entry| entry.id)),
                Err("File is not inside the project".to_string()),
                "{file:?}"
            );
        }
    }

    #[test]
    fn a_file_that_isnt_a_collection_entry_resolves_to_nothing() {
        let (site, _) = make_project_with_file("blog/post.md");
        let site = site
            .file("src/content/blog/data.json", "{}")
            .file("README.md", "# Readme");

        for file in [
            "src/content/blog/data.json",
            "src/content/blog/ghost.md",
            "README.md",
        ] {
            let resolved =
                resolve(&site.path(file), &site.root()).map(|entry| entry.map(|entry| entry.id));
            assert_eq!(resolved, Ok(None), "{file}");
        }
    }

    /// A project whose `blog` collection is `src/blog` with the given pattern,
    /// holding `post.md`, `_draft.md`, `README.md`, `2024/old.md` and `images/a.png`
    fn blog_collection(pattern: &str, skipped: SkippedFiles) -> (Site, Collection) {
        let config = format!(
            "export const collections = {{ blog: defineCollection({{ loader: glob({{ pattern: {pattern}, base: 'src/blog' }}) }}) }};"
        );
        let entry = "---\ntitle: Hi\n---\n";
        let site = [
            "post.md",
            "_draft.md",
            "README.md",
            "2024/old.md",
            "images/a.png",
        ]
        .into_iter()
        .fold(Site::new(&config), |site, file| {
            site.file(&format!("src/blog/{file}"), entry)
        });
        let root = site.root();

        let mut settings = crate::models::preferences::ProjectSettingsData::default();
        settings.collections.insert(
            "blog".to_string(),
            crate::models::preferences::CollectionSettings {
                skipped_files: Some(skipped),
                ..Default::default()
            },
        );
        let scan = collections::scan_project(&root, &settings, &Default::default());
        (site, scan.collections.into_iter().next().unwrap())
    }

    /// The collection's folder stands in for the project the listings check
    /// paths against, since everything listed is inside it
    fn project(collection: &Collection) -> String {
        collection.path.to_string_lossy().to_string()
    }

    #[tokio::test]
    async fn listings_refuse_folders_outside_the_project() {
        let (_temp, blog) = blog_collection("'**/*.md'", SkippedFiles::Hide);
        let outside = tempfile::TempDir::new().unwrap();
        let elsewhere = outside.path().to_string_lossy().to_string();

        assert!(
            scan_directory(elsewhere.clone(), blog.clone(), project(&blog))
                .await
                .is_err()
        );
        let moved = Collection {
            path: outside.path().to_path_buf(),
            ..blog.clone()
        };
        assert!(
            count_collection_files_recursive(moved.clone(), project(&blog))
                .await
                .is_err()
        );
        assert!(scan_collection_files_recursive(moved, project(&blog))
            .await
            .is_err());
        let name = new_file_name(elsewhere, blog.clone(), "post".to_string(), project(&blog));
        assert!(name.await.is_err());
    }

    async fn listed(collection: &Collection, dir: &str) -> (Vec<String>, Vec<(String, bool)>) {
        let result = scan_directory(
            collection.path.join(dir).to_string_lossy().to_string(),
            collection.clone(),
            project(collection),
        )
        .await
        .unwrap();
        let mut dirs: Vec<_> = result.subdirectories.into_iter().map(|d| d.name).collect();
        let mut files: Vec<_> = result
            .files
            .into_iter()
            .map(|f| (format!("{}.{}", f.name, f.extension), f.is_entry))
            .collect();
        dirs.sort();
        files.sort();
        (dirs, files)
    }

    #[tokio::test]
    async fn hides_files_and_folders_the_pattern_leaves_out() {
        let (_temp, blog) = blog_collection("['*.md', '!README.md']", SkippedFiles::Hide);
        let (dirs, files) = listed(&blog, "").await;
        assert!(dirs.is_empty(), "no folder holds an entry");
        assert_eq!(
            files,
            [
                ("_draft.md".to_string(), true),
                ("post.md".to_string(), true)
            ]
        );
    }

    #[tokio::test]
    async fn dims_skipped_files_when_asked() {
        let (_temp, blog) = blog_collection("'**/[^_]*.md'", SkippedFiles::Dim);
        let (dirs, files) = listed(&blog, "").await;
        assert_eq!(dirs, ["2024"]);
        assert_eq!(
            files,
            [
                ("README.md".to_string(), true),
                ("_draft.md".to_string(), false),
                ("post.md".to_string(), true),
            ]
        );
    }

    #[tokio::test]
    async fn counts_and_collects_only_entries() {
        let (_temp, blog) = blog_collection("'**/[^_]*.md'", SkippedFiles::Dim);
        let count = count_collection_files_recursive(blog.clone(), project(&blog))
            .await
            .unwrap();
        assert_eq!(count, 3);
        let files = scan_collection_files_recursive(blog.clone(), project(&blog))
            .await
            .unwrap();
        let mut ids: Vec<_> = files.into_iter().map(|f| f.id).collect();
        ids.sort();
        assert_eq!(ids, ["blog/2024/old", "blog/README", "blog/post"]);
    }

    #[tokio::test]
    async fn ids_are_relative_to_the_base() {
        let temp = tempfile::TempDir::new().unwrap();
        let root = dunce::canonicalize(temp.path()).unwrap();
        std::fs::create_dir_all(root.join("src/content/blog")).unwrap();
        std::fs::write(root.join("src/content/blog/post.md"), "# Hi").unwrap();
        std::fs::write(
            root.join("src/content.config.ts"),
            "export const collections = { posts: defineCollection({ loader: glob({ pattern: 'blog/**/*.md', base: 'src/content' }) }) };",
        )
        .unwrap();
        let scan = collections::scan_project(&root, &Default::default(), &Default::default());
        let posts = &scan.collections[0];
        assert_eq!(posts.path, root.join("src/content/blog"));

        let (_, files) = listed(posts, "").await;
        assert_eq!(files, [("post.md".to_string(), true)]);
        let entry = resolve(&root.join("src/content/blog/post.md"), &root)
            .unwrap()
            .unwrap();
        assert_eq!(entry.id, "posts/blog/post");
    }

    async fn new_name(collection: &Collection, dir: &str, stem: &str) -> Option<String> {
        new_file_name(
            collection.path.join(dir).to_string_lossy().to_string(),
            collection.clone(),
            stem.to_string(),
            project(collection),
        )
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn new_file_names_avoid_clashes_ignoring_case() {
        let (_temp, blog) = blog_collection("'**/*.md'", SkippedFiles::Hide);
        assert_eq!(
            new_name(&blog, "", "today").await.as_deref(),
            Some("today.md")
        );
        assert_eq!(
            new_name(&blog, "", "POST").await.as_deref(),
            Some("POST-1.md")
        );
        assert_eq!(
            new_name(&blog, "2024", "old").await.as_deref(),
            Some("old-1.md")
        );
    }

    #[test]
    fn new_file_templates_prefer_the_new_file_type() {
        let (_temp, mut blog) = blog_collection("'**/*.md'", SkippedFiles::Hide);
        let template = |blog: &Collection| {
            tauri::async_runtime::block_on(new_file_template(blog.clone(), project(blog)))
                .unwrap()
                .map(|path| {
                    // The template's folder and name
                    let path = std::path::Path::new(&path);
                    let folder = path.parent().unwrap().file_name().unwrap();
                    format!(
                        "{}/{}",
                        folder.to_string_lossy(),
                        path.file_name().unwrap().to_string_lossy()
                    )
                })
        };
        let templates = blog.path.join(".astro-editor");
        std::fs::create_dir(&templates).unwrap();
        assert_eq!(template(&blog), None);

        // Either type is used when it's the only one
        std::fs::write(templates.join("template.mdx"), "").unwrap();
        assert_eq!(
            template(&blog).as_deref(),
            Some(".astro-editor/template.mdx")
        );

        std::fs::write(templates.join("template.md"), "").unwrap();
        assert_eq!(
            template(&blog).as_deref(),
            Some(".astro-editor/template.md")
        );
        blog.settings.new_file_type.value = FileType::Mdx;
        assert_eq!(
            template(&blog).as_deref(),
            Some(".astro-editor/template.mdx")
        );

        // Only the collection's folder has one
        std::fs::remove_dir_all(&templates).unwrap();
        std::fs::create_dir(blog.path.join("2024/.astro-editor")).unwrap();
        std::fs::write(blog.path.join("2024/.astro-editor/template.md"), "").unwrap();
        assert_eq!(template(&blog), None);
    }

    #[tokio::test]
    async fn new_file_names_follow_the_pattern() {
        let (_temp, blog) = blog_collection("'**/index.md'", SkippedFiles::Hide);
        assert_eq!(
            new_name(&blog, "", "today").await.as_deref(),
            Some("today/index.md")
        );

        let (_temp, top_level) = blog_collection("'*.md'", SkippedFiles::Hide);
        assert_eq!(
            new_name(&top_level, "", "today").await.as_deref(),
            Some("today.md")
        );
        assert_eq!(new_name(&top_level, "2024", "today").await, None);
    }

    #[tokio::test]
    async fn new_file_names_avoid_names_astro_would_give_the_same_id() {
        let (_temp, blog) = blog_collection("'**/*.md'", SkippedFiles::Hide);
        std::fs::write(blog.path.join("notes.mdx"), "").unwrap();
        std::fs::write(blog.path.join("2024/moved.md"), "---\nslug: taken\n---\n").unwrap();
        assert_eq!(
            new_name(&blog, "", "notes").await.as_deref(),
            Some("notes-1.md")
        );
        assert_eq!(
            new_name(&blog, "", "taken").await.as_deref(),
            Some("taken-1.md")
        );
    }

    #[tokio::test]
    async fn slugs_count_however_the_key_is_written_but_only_in_entries() {
        let (_temp, blog) = blog_collection("['**/*.md', '!README.md']", SkippedFiles::Hide);
        std::fs::write(
            blog.path.join("2024/moved.md"),
            "---\ntitle: Moved\n\"slug\": Quoted\n---\n",
        )
        .unwrap();
        std::fs::write(blog.path.join("README.md"), "---\nslug: hidden\n---\n").unwrap();
        assert_eq!(
            new_name(&blog, "", "quoted").await.as_deref(),
            Some("quoted-1.md")
        );
        assert_eq!(
            new_name(&blog, "", "hidden").await.as_deref(),
            Some("hidden.md")
        );
    }

    async fn rename(
        collection: &Collection,
        file: &str,
        stem: &str,
    ) -> Result<Option<String>, String> {
        let root = collection.path.parent().unwrap().parent().unwrap();
        rename_entry(
            collection.path.join(file).to_string_lossy().to_string(),
            collection.clone(),
            stem.to_string(),
            root.to_string_lossy().to_string(),
        )
        .await
        .map(|path| {
            path.map(|path| {
                path.strip_prefix(&format!("{}/", collection.path.display()))
                    .unwrap_or(&path)
                    .to_string()
            })
        })
    }

    #[tokio::test]
    async fn renames_entries_without_replacing_anything() {
        let (_temp, blog) = blog_collection("'**/*.md'", SkippedFiles::Hide);
        assert_eq!(
            rename(&blog, "post.md", "hello").await,
            Ok(Some("hello.md".to_string()))
        );
        assert!(!blog.path.join("post.md").exists());
        assert_eq!(
            rename(&blog, "hello.md", "readme").await,
            Ok(Some("readme-1.md".to_string()))
        );
        assert_eq!(
            rename(&blog, "readme-1.md", "readme").await,
            Ok(Some("readme-1.md".to_string()))
        );
        assert!(rename(&blog, "2024/old.md", "../escape").await.is_err());
    }

    #[tokio::test]
    async fn renames_an_entry_to_its_own_name_in_another_case() {
        let (_temp, blog) = blog_collection("'**/*.md'", SkippedFiles::Hide);
        assert_eq!(
            rename(&blog, "post.md", "Post").await,
            Ok(Some("Post.md".to_string()))
        );
        let names: Vec<String> = std::fs::read_dir(&blog.path)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert!(names.contains(&"Post.md".to_string()));
    }

    #[tokio::test]
    async fn returns_the_new_path_as_file_entries_give_it() {
        // The frontend compares it with the open file's path, which has `/`
        // separators on every platform
        let (_temp, blog) = blog_collection("'**/*.md'", SkippedFiles::Hide);
        let root = blog.path.parent().unwrap().parent().unwrap();
        let renamed = rename_entry(
            blog.path.join("2024/old.md").to_string_lossy().to_string(),
            blog.clone(),
            "new".to_string(),
            root.to_string_lossy().to_string(),
        )
        .await
        .unwrap()
        .unwrap();

        let entry = FileEntry::new(
            blog.path.join("2024/new.md"),
            blog.name.clone(),
            blog.base.clone(),
        );
        assert_eq!(
            serde_json::json!(renamed),
            serde_json::to_value(entry).unwrap()["path"]
        );
    }

    #[tokio::test]
    async fn never_renames_index_files_or_their_folders() {
        // A folder of entries with an index page, and a folder per entry
        for pattern in ["'**/*.md'", "'**/index.md'"] {
            let (_temp, blog) = blog_collection(pattern, SkippedFiles::Hide);
            std::fs::write(blog.path.join("2024/index.md"), "").unwrap();
            assert_eq!(
                rename(&blog, "2024/index.md", "lake").await,
                Err(INDEX_FILES_KEEP_THEIR_NAME.to_string())
            );
            assert!(blog.path.join("2024/index.md").exists());
            assert!(blog.path.join("2024/old.md").exists());
        }
    }

    #[tokio::test]
    async fn renames_nothing_when_no_name_would_be_an_entry() {
        let (_temp, top_level) = blog_collection("'*.md'", SkippedFiles::Hide);
        assert_eq!(rename(&top_level, "2024/old.md", "new").await, Ok(None));
        assert!(top_level.path.join("2024/old.md").exists());
    }
}
