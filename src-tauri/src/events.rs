//! Every event Rust sends the frontend, typed on both sides: each is in
//! `collect_events!` in `bindings.rs`, and the frontend listens through
//! `events` from `@/lib/bindings`, so renaming or changing one is a type error
//! on the other side. An event's name is its type's name in kebab case
//! (`FileChanged` is `file-changed`). Send one with `.emit(app)`.

use serde::{Deserialize, Serialize};
use specta::Type;
use tauri_specta::Event;

/// Defines events without a payload
macro_rules! signals {
    ($($name:ident),* $(,)?) => {
        $(
            #[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
            pub struct $name;
        )*
    };
}

// One per native menu item, sent when it's chosen. The Windows menu, drawn
// by the frontend, sends the same events
signals!(
    MenuOpenProject,
    MenuProjectSettings,
    MenuNewFile,
    MenuSave,
    MenuToggleLeftSidebar,
    MenuToggleRightSidebar,
    MenuCheckUpdates,
    MenuPreferences,
    MenuHelpUserGuide,
    MenuHelpKeyboardShortcuts,
    MenuFormatBold,
    MenuFormatItalic,
    MenuFormatLink,
    MenuFormatH1,
    MenuFormatH2,
    MenuFormatH3,
    MenuFormatH4,
    MenuFormatParagraph,
);

// The app is about to quit: save, then call `quit_app`
signals!(QuitRequested);

// The content config or a schema Astro generates changed, or the schemas
// folder appeared, so the project needs scanning again
signals!(SchemaChanged);

/// A right sidebar tab's menu item, with the tab's id, from the menu item ids
/// in `lib.rs` (`toggle_right_sidebar_tab_<tab id>`), which are written by hand
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
pub struct MenuToggleRightSidebarTab(pub String);

/// A Markdown or MDX file in a watched folder changed on disk
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
pub struct FileChanged {
    /// With `/` separators
    pub path: String,
    /// What happened, as the watcher describes it (`Modify(Data(Content))`…)
    pub kind: String,
}

/// Sent now and then while the project at this path is watched, as a safety
/// net for changes the watcher missed
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
pub struct WatcherRescan(pub String);

/// The watcher for the project at this path stopped and couldn't be rebuilt
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
pub struct WatcherError(pub String);

/// The watcher for the project at this path stopped and was rebuilt, so it
/// may have missed changes meanwhile
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
pub struct WatcherRebuilt(pub String);

/// Files changed in the project at this path in a way that may change its git
/// state
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
pub struct GitChanged(pub String);

/// A toast for the frontend to show
#[derive(Debug, Clone, Serialize, Deserialize, Type, Event)]
pub struct RustToast {
    pub kind: ToastKind,
    pub message: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum ToastKind {
    Success,
    Error,
    Warning,
    Info,
}
