#[cfg(debug_assertions)]
mod agent_bridge;
mod bindings;
mod collections;
mod commands;
mod content_config;
mod data_store;
mod events;
mod frontmatter;
mod git;
mod heic;
mod mdx_components;
mod mdx_esm;
mod models;
mod outside_changes;
mod parser;
mod preferences;
mod process;
mod project_file;
mod schema_merger;
mod shell_env;
mod telemetry;
#[cfg(test)]
mod test_support;
mod utils;
mod window_state;
mod yaml;

use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{
    menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu},
    Manager,
};
use tauri_specta::Event as _;

// Store menu item references for later access
struct MenuState {
    format_items: HashMap<String, MenuItem<tauri::Wry>>,
}

impl MenuState {
    fn new() -> Self {
        Self {
            format_items: HashMap::new(),
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Export TypeScript bindings in debug mode
    #[cfg(debug_assertions)]
    bindings::export_bindings();

    let builder = bindings::generate_bindings();
    let invoke_handler = builder.invoke_handler();

    #[allow(unused_mut)]
    let mut tauri_builder = tauri::Builder::default();

    // The single-instance plugin MUST be registered first. On Windows/Linux a deep
    // link spawns a new process with the URL as a CLI argument; this plugin forwards
    // that to the already-running instance (via the `deep-link` feature) and focuses
    // it, instead of opening a second window. On macOS, Launch Services keeps a bundled
    // app single-instance; `tauri dev` runs the binary directly, so there the plugin's
    // socket (named after the identifier) is what stops a second copy of a dev slot.
    #[cfg(desktop)]
    {
        tauri_builder =
            tauri_builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }));
    }

    tauri_builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin({
            #[allow(unused_mut)]
            let mut targets = vec![
                tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
                tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir {
                    file_name: None,
                }),
            ];
            // On Linux the Webview target deadlocks on the first log call inside
            // setup(): WebKitGTK's IPC socket is registered before the webview
            // process exists, so setup() never returns and the window never appears
            #[cfg(not(target_os = "linux"))]
            targets.push(tauri_plugin_log::Target::new(
                tauri_plugin_log::TargetKind::Webview,
            ));
            tauri_plugin_log::Builder::new()
                .targets(targets)
                .level(log::LevelFilter::Debug)
                // Window and webview internals log every focus change at trace level
                .level_for("tao", log::LevelFilter::Info)
                .level_for("wry", log::LevelFilter::Info)
                // The defaults (40 KB, KeepOne) delete the whole file every time it
                // fills, which leaves support logs and `bun run app logs` nearly
                // empty. A full file is renamed with its date instead, and the two
                // most recent are kept
                .max_file_size(5_000_000)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(2))
                .build()
        })
        .plugin(tauri_plugin_os::init())
        .manage(commands::watcher::init_watcher_state())
        .manage(commands::git::GitWatcherState::default())
        .manage(window_state::WindowStateCache::default())
        .setup(move |app| {
            // Before anything can send one of the typed events
            builder.mount_events(app);

            // Log app startup information
            let package_info = app.package_info();
            log::info!("Astro Editor v{} starting up", package_info.version);
            log::info!("Platform: {}", std::env::consts::OS);
            log::info!("Architecture: {}", std::env::consts::ARCH);

            // Send telemetry on startup (non-blocking, fails silently). Only official
            // release builds send it; see telemetry::enabled.
            if telemetry::enabled() {
                let app_handle = app.handle().clone();
                let version = package_info.version.to_string();
                tauri::async_runtime::spawn(async move {
                    if let Ok(app_data_dir) = app_handle.path().app_local_data_dir() {
                        if let Err(e) = telemetry::send_telemetry_event(app_data_dir, version).await
                        {
                            log::warn!(
                                "Telemetry event failed (this is expected and safe to ignore): {e}"
                            );
                        }
                    }
                });
            }

            // Make the dev build easy to tell apart in Mission Control and the Window menu.
            // `tauri:dev` passes a title naming the checkout's dev slot and branch.
            #[cfg(debug_assertions)]
            if let Some(window) = app.get_webview_window("main") {
                let title = std::env::var("ASTRO_EDITOR_DEV_TITLE")
                    .unwrap_or_else(|_| "Astro Editor (Dev)".to_string());
                let _ = window.set_title(&title);
            }

            if let Some(window) = app.get_webview_window("main") {
                window_state::restore(&window);
            }

            #[cfg(debug_assertions)]
            agent_bridge::start(app.handle());

            #[cfg(target_os = "macos")]
            commands::quit::install_terminate_hook(app.handle());

            // Create menu state
            let mut menu_state = MenuState::new();

            // Create the menu bar. Accelerators use CmdOrCtrl, never Cmd, Command, Super
            // or Meta: Windows menus only take Ctrl, Alt and Shift, and muda fails the
            // whole menu on any other modifier, which aborts startup. Gate macOS-only
            // shortcuts on the platform, like Enter Full Screen's.
            let file_menu = Submenu::with_items(
                app,
                "File",
                true,
                &[
                    &MenuItem::with_id(
                        app,
                        "open_project",
                        "Open Project...",
                        true,
                        Some("CmdOrCtrl+Shift+O"),
                    )?,
                    &MenuItem::with_id(
                        app,
                        "project_settings",
                        "Project Settings...",
                        true,
                        None::<&str>,
                    )?,
                    &PredefinedMenuItem::separator(app)?,
                    &MenuItem::with_id(app, "new_file", "New File", true, Some("CmdOrCtrl+N"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &MenuItem::with_id(app, "save", "Save", true, Some("CmdOrCtrl+S"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::close_window(app, Some("Close"))?,
                ],
            )?;

            // Create format menu items and store references
            let format_bold =
                MenuItem::with_id(app, "format_bold", "Bold", false, Some("CmdOrCtrl+B"))?;
            let format_italic =
                MenuItem::with_id(app, "format_italic", "Italic", false, Some("CmdOrCtrl+I"))?;
            let format_link =
                MenuItem::with_id(app, "format_link", "Add Link", false, Some("CmdOrCtrl+K"))?;
            let format_h1 = MenuItem::with_id(
                app,
                "format_h1",
                "Heading 1",
                false,
                Some("Alt+CmdOrCtrl+1"),
            )?;
            let format_h2 = MenuItem::with_id(
                app,
                "format_h2",
                "Heading 2",
                false,
                Some("Alt+CmdOrCtrl+2"),
            )?;
            let format_h3 = MenuItem::with_id(
                app,
                "format_h3",
                "Heading 3",
                false,
                Some("Alt+CmdOrCtrl+3"),
            )?;
            let format_h4 = MenuItem::with_id(
                app,
                "format_h4",
                "Heading 4",
                false,
                Some("Alt+CmdOrCtrl+4"),
            )?;
            let format_paragraph = MenuItem::with_id(
                app,
                "format_paragraph",
                "Paragraph",
                false,
                Some("Alt+CmdOrCtrl+0"),
            )?;

            // Store references for later access
            menu_state
                .format_items
                .insert("format_bold".to_string(), format_bold.clone());
            menu_state
                .format_items
                .insert("format_italic".to_string(), format_italic.clone());
            menu_state
                .format_items
                .insert("format_link".to_string(), format_link.clone());
            menu_state
                .format_items
                .insert("format_h1".to_string(), format_h1.clone());
            menu_state
                .format_items
                .insert("format_h2".to_string(), format_h2.clone());
            menu_state
                .format_items
                .insert("format_h3".to_string(), format_h3.clone());
            menu_state
                .format_items
                .insert("format_h4".to_string(), format_h4.clone());
            menu_state
                .format_items
                .insert("format_paragraph".to_string(), format_paragraph.clone());

            let edit_menu = Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, Some("Undo"))?,
                    &PredefinedMenuItem::redo(app, Some("Redo"))?,
                    &PredefinedMenuItem::separator(app)?,
                    &PredefinedMenuItem::cut(app, Some("Cut"))?,
                    &PredefinedMenuItem::copy(app, Some("Copy"))?,
                    &PredefinedMenuItem::paste(app, Some("Paste"))?,
                    &PredefinedMenuItem::select_all(app, Some("Select All"))?,
                    &PredefinedMenuItem::separator(app)?,
                    // Text formatting
                    &format_bold,
                    &format_italic,
                    &format_link,
                    &PredefinedMenuItem::separator(app)?,
                    // Heading transformations
                    &format_h1,
                    &format_h2,
                    &format_h3,
                    &format_h4,
                    &format_paragraph,
                ],
            )?;

            let view_menu = Submenu::with_items(
                app,
                "View",
                true,
                &[
                    &MenuItem::with_id(
                        app,
                        "toggle_left_sidebar",
                        "Toggle Left Sidebar",
                        true,
                        Some("CmdOrCtrl+1"),
                    )?,
                    &MenuItem::with_id(
                        app,
                        "toggle_right_sidebar",
                        "Toggle Right Sidebar",
                        true,
                        None::<&str>,
                    )?,
                    &PredefinedMenuItem::separator(app)?,
                    // The right sidebar's tabs (RIGHT_SIDEBAR_TABS in
                    // src/lib/right-sidebar.ts): ids are toggle_right_sidebar_tab_<tab id>
                    &MenuItem::with_id(
                        app,
                        "toggle_right_sidebar_tab_frontmatter",
                        "Toggle Frontmatter Panel",
                        true,
                        Some("CmdOrCtrl+2"),
                    )?,
                    &MenuItem::with_id(
                        app,
                        "toggle_right_sidebar_tab_copyedit",
                        "Toggle Copyedit Panel",
                        true,
                        Some("CmdOrCtrl+3"),
                    )?,
                    &PredefinedMenuItem::separator(app)?,
                    &MenuItem::with_id(
                        app,
                        "enter_fullscreen",
                        "Enter Full Screen",
                        true,
                        // Windows and Linux use F11 (useKeyboardShortcuts)
                        cfg!(target_os = "macos").then_some("Ctrl+Cmd+F"),
                    )?,
                ],
            )?;

            // On macOS, AppKit's own Quit item sends `terminate:` straight from the
            // menu, like the Dock does, so commands/quit.rs can save first. A custom
            // item would send it from inside a tao event callback, which hangs.
            #[cfg(target_os = "macos")]
            let quit_item = PredefinedMenuItem::quit(app, Some("Quit Astro Editor"))?;
            #[cfg(not(target_os = "macos"))]
            let quit_item =
                MenuItem::with_id(app, "quit", "Quit Astro Editor", true, Some("CmdOrCtrl+Q"))?;

            // Apple's standard About panel on macOS (muda's own dialog elsewhere,
            // which ignores the credits). On macOS it takes the icon and the
            // copyright (bundle.copyright in tauri.conf.json, as NSHumanReadableCopyright)
            // from the app bundle. A dev build isn't bundled, so it has no copyright
            // there and would show a folder for the icon: give it the icon.
            let about = AboutMetadata {
                name: Some(app.package_info().name.clone()),
                version: Some(app.package_info().version.to_string()),
                // Leaves out the build number Apple shows in brackets, which is the same
                short_version: Some(String::new()),
                credits: Some("Writer mode for your Astro content.\nastroeditor.danny.is".into()),
                #[cfg(debug_assertions)]
                icon: Some(tauri::include_image!("icons/128x128@2x.png")),
                ..Default::default()
            };

            let app_menu = Submenu::with_items(
                app,
                "Astro Editor",
                true,
                &[
                    &PredefinedMenuItem::about(app, Some("About Astro Editor"), Some(about))?,
                    &PredefinedMenuItem::separator(app)?,
                    &MenuItem::with_id(
                        app,
                        "check_updates",
                        "Check for Updates...",
                        true,
                        None::<&str>,
                    )?,
                    &PredefinedMenuItem::separator(app)?,
                    &MenuItem::with_id(
                        app,
                        "preferences",
                        "Preferences...",
                        true,
                        Some("CmdOrCtrl+,"),
                    )?,
                    &PredefinedMenuItem::separator(app)?,
                ],
            )?;
            // Hiding apps is a macOS idea. On Linux muda shows these items disabled,
            // still holding Ctrl+H and Ctrl+Alt+H.
            #[cfg(target_os = "macos")]
            app_menu.append_items(&[
                &PredefinedMenuItem::hide(app, Some("Hide Astro Editor"))?,
                &PredefinedMenuItem::hide_others(app, Some("Hide Others"))?,
                &PredefinedMenuItem::show_all(app, Some("Show All"))?,
                &PredefinedMenuItem::separator(app)?,
            ])?;
            app_menu.append(&quit_item)?;

            let help_menu = Submenu::with_items(
                app,
                "Help",
                true,
                &[
                    &MenuItem::with_id(
                        app,
                        "help_user_guide",
                        "Astro Editor User Guide",
                        true,
                        None::<&str>,
                    )?,
                    &MenuItem::with_id(
                        app,
                        "help_keyboard_shortcuts",
                        "Keyboard Shortcuts",
                        true,
                        None::<&str>,
                    )?,
                ],
            )?;

            let menu = Menu::with_items(
                app,
                &[&app_menu, &file_menu, &edit_menu, &view_menu, &help_menu],
            )?;
            app.set_menu(menu)?;

            // Store menu state for later access
            app.manage(Mutex::new(menu_state));

            // Handle menu events
            app.on_menu_event(move |app, event| match event.id().as_ref() {
                "open_project" => {
                    let _ = crate::events::MenuOpenProject.emit(app);
                }
                "project_settings" => {
                    let _ = crate::events::MenuProjectSettings.emit(app);
                }
                "new_file" => {
                    let _ = crate::events::MenuNewFile.emit(app);
                }
                "save" => {
                    let _ = crate::events::MenuSave.emit(app);
                }
                "toggle_left_sidebar" => {
                    let _ = crate::events::MenuToggleLeftSidebar.emit(app);
                }
                "toggle_right_sidebar" => {
                    let _ = crate::events::MenuToggleRightSidebar.emit(app);
                }
                id if id.starts_with("toggle_right_sidebar_tab_") => {
                    let tab = id.trim_start_matches("toggle_right_sidebar_tab_");
                    let _ = crate::events::MenuToggleRightSidebarTab(tab.to_string()).emit(app);
                }
                "enter_fullscreen" => {
                    // Toggle, so Ctrl+Cmd+F also leaves full screen
                    if let Some(window) = app.get_webview_window("main") {
                        if let Ok(is_fullscreen) = window.is_fullscreen() {
                            let _ = window.set_fullscreen(!is_fullscreen);
                        }
                    }
                }
                "check_updates" => {
                    log::info!("Check for Updates menu item clicked");
                    let _ = crate::events::MenuCheckUpdates.emit(app);
                }
                "preferences" => {
                    let _ = crate::events::MenuPreferences.emit(app);
                }
                "help_user_guide" => {
                    let _ = crate::events::MenuHelpUserGuide.emit(app);
                }
                "help_keyboard_shortcuts" => {
                    let _ = crate::events::MenuHelpKeyboardShortcuts.emit(app);
                }
                // Windows and Linux (macOS uses AppKit's Quit item)
                "quit" => commands::quit::request_quit(app),
                // Text formatting menu items
                "format_bold" => {
                    let _ = crate::events::MenuFormatBold.emit(app);
                }
                "format_italic" => {
                    let _ = crate::events::MenuFormatItalic.emit(app);
                }
                "format_link" => {
                    let _ = crate::events::MenuFormatLink.emit(app);
                }
                "format_h1" => {
                    let _ = crate::events::MenuFormatH1.emit(app);
                }
                "format_h2" => {
                    let _ = crate::events::MenuFormatH2.emit(app);
                }
                "format_h3" => {
                    let _ = crate::events::MenuFormatH3.emit(app);
                }
                "format_h4" => {
                    let _ = crate::events::MenuFormatH4.emit(app);
                }
                "format_paragraph" => {
                    let _ = crate::events::MenuFormatParagraph.emit(app);
                }
                _ => {}
            });

            Ok(())
        })
        .invoke_handler(invoke_handler)
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app_handle, event| match event {
            // macOS: Hide window instead of quitting when red X is clicked
            tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } if cfg!(target_os = "macos") && label == "main" => {
                api.prevent_close();
                window_state::save(app_handle);
                if let Some(window) = app_handle.get_webview_window(&label) {
                    let _ = window.hide();
                }
            }
            tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_),
                ..
            } if label == "main" => {
                if let Some(window) = app_handle.get_webview_window(&label) {
                    window_state::track(&window);
                }
            }
            // Windows and Linux: closing the main window quits, so save first
            tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::CloseRequested { api, .. },
                ..
            } if label == "main" => {
                api.prevent_close();
                commands::quit::request_quit(app_handle);
            }
            // macOS: Reopen window when dock icon is clicked
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows,
                ..
            } if !has_visible_windows => {
                // Hiding doesn't change the window's size or position, so there's
                // nothing to restore
                if let Some(window) = app_handle.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            // Teardown goes here, not in ExitRequested, which doesn't fire for Cmd+Q on macOS
            tauri::RunEvent::Exit => {
                log::info!("Application exiting");
                window_state::save(app_handle);
                #[cfg(debug_assertions)]
                agent_bridge::stop(app_handle);
            }
            _ => {}
        });
}
