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
