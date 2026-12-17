//! The records of the Outside changes feature (`crate::outside_changes`).
//! Paths are relative to the project. Each runs on the pool for blocking
//! work, since they share a lock and forgetting them all, or pruning a
//! project's, can take a while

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
    let records = Records::from_app(&app)?;
    run_blocking(move || Ok(records.read(&project_id, &path))).await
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
    let records = Records::from_app(&app)?;
    run_blocking(move || records.write(&project_id, &path, record)).await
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
    let records = Records::from_app(&app)?;
    run_blocking(move || records.rename(&project_id, &from, &to)).await
}

/// Forgets the record of the entry at `path`
#[tauri::command]
#[specta::specta]
pub async fn forget_outside_changes(
    app: tauri::AppHandle,
    project_id: String,
    path: String,
) -> Result<(), String> {
    let records = Records::from_app(&app)?;
    run_blocking(move || {
        records.forget(&project_id, &path);
        Ok(())
    })
    .await
}

/// Forgets every record, of every project
#[tauri::command]
#[specta::specta]
pub async fn forget_all_outside_changes(app: tauri::AppHandle) -> Result<(), String> {
    let records = Records::from_app(&app)?;
    run_blocking(move || records.forget_all()).await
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
