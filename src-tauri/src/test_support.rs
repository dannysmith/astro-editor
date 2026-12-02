//! Helpers shared by tests across modules

use std::path::{Path, PathBuf};

/// `test-data/`, where everything the tests read lives (see its README)
pub fn test_data() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../test-data")
}

/// Checks `actual` against the snapshot in `path`, or with `UPDATE_SNAPSHOTS`
/// set, writes it there. Sections start with `=== `, and the first that
/// differs is shown
pub fn check_snapshot(path: &Path, actual: String) {
    if std::env::var_os("UPDATE_SNAPSHOTS").is_some() {
        std::fs::write(path, actual).unwrap();
        return;
    }
    let expected = std::fs::read_to_string(path).unwrap_or_default();
    let sections = |text: &str| text.split("\n=== ").map(String::from).collect::<Vec<_>>();
    let first_difference = sections(&actual)
        .into_iter()
        .zip(sections(&expected))
        .find(|(a, e)| a != e);
    let name = path.strip_prefix(test_data()).unwrap_or(path).display();
    assert!(
        actual == expected,
        "{name} differs, first at:\n{first_difference:#?}\nIf that's intended, rerun with UPDATE_SNAPSHOTS=1 and review the diff."
    );
}

/// A project in a temporary folder, removed when it's dropped. Build one with
/// `Site::new(config).file(path, content)`, paths relative to its root
pub struct Site(tempfile::TempDir);

impl Site {
    /// A project with `src/`, and `src/content.config.ts` holding `config`
    /// unless it's empty
    pub fn new(config: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("src")).unwrap();
        if !config.is_empty() {
            std::fs::write(dir.path().join("src/content.config.ts"), config).unwrap();
        }
        Self(dir)
    }

    /// A copy of a site in `test-data/`, without its `node_modules`, so a scan
    /// reads only the committed files: Astro also writes a data store to
    /// `node_modules/.astro/`, and the newer store wins
    pub fn copy_of(name: &str) -> Self {
        let source = test_data().join(name);
        let dir = tempfile::tempdir().unwrap();
        let files = walkdir::WalkDir::new(&source)
            .into_iter()
            .filter_entry(|entry| entry.file_name() != "node_modules")
            .map(Result::unwrap)
            .filter(|entry| entry.file_type().is_file());
        for entry in files {
            let to = dir.path().join(entry.path().strip_prefix(&source).unwrap());
            std::fs::create_dir_all(to.parent().unwrap()).unwrap();
            std::fs::copy(entry.path(), to).unwrap();
        }
        Self(dir)
    }

    pub fn dir(self, path: &str) -> Self {
        std::fs::create_dir_all(self.0.path().join(path)).unwrap();
        self
    }

    pub fn file(self, path: &str, content: &str) -> Self {
        let path = self.0.path().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
        self
    }

    /// The project's folder, resolved as the app resolves a project it opens
    /// (macOS's temp folder is behind a symlink)
    pub fn root(&self) -> PathBuf {
        dunce::canonicalize(self.0.path()).unwrap()
    }

    /// A path in the project, under `root`
    pub fn path(&self, relative: &str) -> PathBuf {
        self.root().join(relative)
    }
}
