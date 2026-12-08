//! The records of the Outside changes feature (`crate::outside_changes`).
//! Paths are relative to the project.

use crate::commands::run_blocking;
use crate::outside_changes::{EntryRecord, Records};
use std::path::PathBuf;

/// The record of the entry at `path`, if there is one
#[tauri::command]
#[specta::specta]
pub async fn read_outside_changes(
    app: tauri::AppHandle,
    project_id: String,
    path: String,
) -> Result<Option<EntryRecord>, String> {
    Ok(Records::from_app(&app)?.read(&project_id, &path))
}

/// Keeps the record of the entry at `path`
#[tauri::command]
#[specta::specta]
pub async fn keep_outside_changes(
    app: tauri::AppHandle,
    project_id: String,
    path: String,
    record: EntryRecord,
) -> Result<(), String> {
    Records::from_app(&app)?.write(&project_id, &path, record)
}

/// Moves a record when AE renames its entry
#[tauri::command]
#[specta::specta]
pub async fn move_outside_changes(
    app: tauri::AppHandle,
    project_id: String,
    from: String,
    to: String,
) -> Result<(), String> {
    Records::from_app(&app)?.rename(&project_id, &from, &to)
}

/// Forgets the record of the entry at `path`
#[tauri::command]
#[specta::specta]
pub async fn forget_outside_changes(
    app: tauri::AppHandle,
    project_id: String,
    path: String,
) -> Result<(), String> {
    Records::from_app(&app)?.forget(&project_id, &path);
    Ok(())
}

/// Forgets every record, of every project
#[tauri::command]
#[specta::specta]
pub async fn forget_all_outside_changes(app: tauri::AppHandle) -> Result<(), String> {
    Records::from_app(&app)?.forget_all()
}

/// Forgets the records of entries gone from the project at `project_path`,
/// and old ones with nothing to accept
#[tauri::command]
#[specta::specta]
pub async fn prune_outside_changes(
    app: tauri::AppHandle,
    project_id: String,
    project_path: String,
) -> Result<(), String> {
    let records = Records::from_app(&app)?;
    run_blocking(move || {
        records.prune(&project_id, &PathBuf::from(project_path));
        Ok(())
    })
    .await
}
