//! The records of the Outside changes feature: for every entry the writer
//! opens, the text AE last had from its file, and while there are changes not
//! yet accepted, the changes and the writer's own spans
//! (see `src/lib/editor/extensions/outside-changes/`). So a change made while
//! AE was closed, or the entry wasn't open, shows when it opens.
//!
//! One file per entry, in `outside-changes/<project id>/` in app data, named
//! by a hash of the entry's path relative to the project, which the file
//! holds too. The frontend keeps them while the feature is on and forgets
//! them all when it's switched off.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{path::BaseDirectory, Manager};

/// How long a record with nothing to accept is kept after it's last written
const IDLE_DAYS: u64 = 90;

/// Held while reading or writing records, so a write never lands mid-read
static LOCK: Mutex<()> = Mutex::new(());

/// A stretch of an entry's body, in UTF-16 code units, as the editor counts
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct Span {
    pub from: u32,
    pub to: u32,
}

/// Where the document differs from the accepted text, and what it replaced
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct KeptChange {
    pub from: u32,
    pub to: u32,
    pub removed: String,
}

/// An entry's record. The accepted text is `doc` with `changes` put back
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, specta::Type)]
pub struct EntryRecord {
    /// The body on disk, as the editor last had it
    pub doc: String,
    /// The changes not yet accepted, in `doc`
    pub changes: Vec<KeptChange>,
    pub mine: Vec<Span>,
}

/// A record as it's stored
#[derive(Serialize, Deserialize)]
struct Stored {
    /// The entry's path relative to the project
    path: String,
    record: EntryRecord,
    /// When it was written, in seconds since the Unix epoch
    at: u64,
}

pub struct Records {
    dir: PathBuf,
}

impl Records {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    pub fn from_app(app: &tauri::AppHandle) -> Result<Self, String> {
        let app_data = app
            .path()
            .resolve("", BaseDirectory::AppLocalData)
            .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
        Ok(Self::new(app_data.join(FOLDER)))
    }

    /// The record of the entry at `path` (relative to the project). One that
    /// can't be read is dropped
    pub fn read(&self, project: &str, path: &str) -> Option<EntryRecord> {
        let _held = lock();
        let file = self.file(project, path);
        let text = std::fs::read_to_string(&file).ok()?;
        match serde_json::from_str::<Stored>(&text) {
            Ok(stored) if stored.path == path => Some(stored.record),
            // Another path with the same hash
            Ok(_) => None,
            Err(_) => {
                let _ = std::fs::remove_file(&file);
                None
            }
        }
    }

    /// Keeps the record of the entry at `path`. Written to a temporary file
    /// and renamed over the old one, so a crash can't leave half a record
    pub fn write(&self, project: &str, path: &str, record: EntryRecord) -> Result<(), String> {
        let _held = lock();
        self.write_unlocked(project, path, record)
    }

    /// Moves a record when AE renames its entry
    pub fn rename(&self, project: &str, from: &str, to: &str) -> Result<(), String> {
        let _held = lock();
        let file = self.file(project, from);
        let Some(stored) = std::fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str::<Stored>(&text).ok())
            .filter(|stored| stored.path == from)
        else {
            return Ok(());
        };
        self.write_unlocked(project, to, stored.record)?;
        let _ = std::fs::remove_file(file);
        Ok(())
    }

    /// Forgets the record of the entry at `path`
    pub fn forget(&self, project: &str, path: &str) {
        let _held = lock();
        let _ = std::fs::remove_file(self.file(project, path));
    }

    /// Forgets every record, of every project
    pub fn forget_all(&self) -> Result<(), String> {
        let _held = lock();
        match std::fs::remove_dir_all(&self.dir) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                Err(format!("Failed to forget outside changes: {e}"))
            }
            _ => Ok(()),
        }
    }

    /// Forgets the records of entries whose files are gone from the project at
    /// `root`, and those with nothing to accept not written for `IDLE_DAYS`.
    /// A record with changes not yet accepted stays while its file does. The
    /// lock is taken a file at a time, so reading the record of the entry
    /// opening meanwhile waits for one file at most
    pub fn prune(&self, project: &str, root: &Path) {
        let Ok(files) = std::fs::read_dir(self.dir.join(project)) else {
            return;
        };
        let idle_before = now().saturating_sub(IDLE_DAYS * 24 * 60 * 60);
        for file in files.flatten().map(|entry| entry.path()) {
            let _held = lock();
            let stored = std::fs::read_to_string(&file)
                .ok()
                .and_then(|text| serde_json::from_str::<Stored>(&text).ok());
            let keep = stored.is_some_and(|stored| {
                root.join(&stored.path).is_file()
                    && (!stored.record.changes.is_empty() || stored.at >= idle_before)
            });
            if !keep {
                let _ = std::fs::remove_file(file);
            }
        }
    }

    fn write_unlocked(&self, project: &str, path: &str, record: EntryRecord) -> Result<(), String> {
        let file = self.file(project, path);
        if let Some(parent) = file.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create the outside changes folder: {e}"))?;
        }
        let stored = Stored {
            path: path.to_string(),
            record,
            at: now(),
        };
        let json = serde_json::to_string(&stored)
            .map_err(|e| format!("Failed to serialize a record: {e}"))?;
        let temp = file.with_extension("json.tmp");
        std::fs::write(&temp, json)
            .and_then(|()| std::fs::rename(&temp, &file))
            .map_err(|e| format!("Failed to write a record: {e}"))
    }

    fn file(&self, project: &str, path: &str) -> PathBuf {
        self.dir
            .join(project)
            .join(format!("{:016x}.json", fnv1a(path.as_bytes())))
    }
}

/// The folder in app data that holds the records
pub const FOLDER: &str = "outside-changes";

/// FNV-1a, a hash that stays the same across Rust versions, unlike `std`'s
fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, byte| {
        (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3)
    })
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_secs())
}

fn lock() -> std::sync::MutexGuard<'static, ()> {
    LOCK.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A record of `doc`, with a change at its start that replaced `removed`
    fn record(doc: &str, removed: Option<&str>) -> EntryRecord {
        EntryRecord {
            doc: doc.to_string(),
            changes: removed
                .map(|removed| KeptChange {
                    from: 0,
                    to: 1,
                    removed: removed.to_string(),
                })
                .into_iter()
                .collect(),
            mine: vec![],
        }
    }

    fn setup() -> (tempfile::TempDir, Records) {
        let dir = tempfile::tempdir().unwrap();
        let records = Records::new(dir.path().join(FOLDER));
        (dir, records)
    }

    #[test]
    fn keeps_moves_and_forgets_a_record() {
        let (_dir, records) = setup();
        let a = record("A dog.\n", Some("A cat"));
        records
            .write("site", "src/content/a.md", a.clone())
            .unwrap();
        assert_eq!(records.read("site", "src/content/a.md"), Some(a.clone()));
        assert_eq!(records.read("other", "src/content/a.md"), None);

        records
            .rename("site", "src/content/a.md", "src/content/b.md")
            .unwrap();
        assert_eq!(records.read("site", "src/content/a.md"), None);
        assert_eq!(records.read("site", "src/content/b.md"), Some(a));

        records.forget("site", "src/content/b.md");
        assert_eq!(records.read("site", "src/content/b.md"), None);
    }

    #[test]
    fn drops_a_record_that_cant_be_read() {
        let (_dir, records) = setup();
        let file = records.file("site", "a.md");
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "{ not json").unwrap();
        assert_eq!(records.read("site", "a.md"), None);
        assert!(!file.exists());
    }

    #[test]
    fn prunes_records_of_files_gone_and_idle_records() {
        let (dir, records) = setup();
        let root = dir.path().join("project");
        std::fs::create_dir_all(&root).unwrap();
        for name in ["kept.md", "pending.md", "idle.md"] {
            std::fs::write(root.join(name), "Text.\n").unwrap();
        }
        records
            .write("site", "kept.md", record("Text.\n", None))
            .unwrap();
        records
            .write("site", "gone.md", record("Text.\n", None))
            .unwrap();
        // Written long ago: kept only with changes to accept
        for (path, removed) in [("pending.md", Some("Old")), ("idle.md", None)] {
            let stored = Stored {
                path: path.to_string(),
                record: record("Text.\n", removed),
                at: 0,
            };
            let json = serde_json::to_string(&stored).unwrap();
            std::fs::write(records.file("site", path), json).unwrap();
        }

        records.prune("site", &root);

        assert!(records.read("site", "kept.md").is_some());
        assert!(records.read("site", "pending.md").is_some());
        assert!(records.read("site", "gone.md").is_none());
        assert!(records.read("site", "idle.md").is_none());
    }

    #[test]
    fn forgets_every_record() {
        let (_dir, records) = setup();
        records.write("site", "a.md", record("A.\n", None)).unwrap();
        records
            .write("other", "b.md", record("B.\n", None))
            .unwrap();
        records.forget_all().unwrap();
        assert_eq!(records.read("site", "a.md"), None);
        assert_eq!(records.read("other", "b.md"), None);
        // Nothing left to forget is fine
        records.forget_all().unwrap();
    }
}
