//! Plinthio Server for macOS and Windows: a menu bar (macOS) or system tray (Windows) app
//! that runs a Plinthio server on this computer. The server itself is the same Node backend
//! and web app as the Docker image, bundled with Node, ffmpeg, poppler and 7-Zip; see
//! server.rs for how it is run and scripts/prepare-bundle.mjs for what is bundled.

mod server;

use serde::{Deserialize, Serialize};
use server::{Paths, Server, State};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_opener::OpenerExt;

const DEFAULT_PORT: u16 = 8088;
const BACKGROUND_ARG: &str = "--background";

#[derive(Serialize, Deserialize, Clone)]
struct Settings {
    port: u16,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { port: DEFAULT_PORT }
    }
}

struct AppState {
    server: Server,
    base: PathBuf,
    data_dir: PathBuf,
    log_dir: PathBuf,
    settings: Mutex<Settings>,
}

fn settings_file(base: &Path) -> PathBuf {
    base.join("server-app.json")
}

fn load_settings(base: &Path) -> Settings {
    fs::read_to_string(settings_file(base))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_settings(base: &Path, settings: &Settings) -> Result<(), String> {
    fs::create_dir_all(base).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(settings_file(base), json).map_err(|e| e.to_string())
}

fn local_url(port: u16) -> String {
    format!("http://localhost:{port}")
}

fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn open_in_browser(app: &AppHandle) {
    let port = app.state::<AppState>().server.status().port;
    let _ = app.opener().open_url(local_url(port), None::<&str>);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusView {
    state: State,
    message: String,
    port: u16,
    local_url: String,
    lan_url: Option<String>,
    data_dir: String,
    log_file: String,
    version: String,
    autostart: bool,
}

#[tauri::command]
fn status(app: AppHandle) -> StatusView {
    let state = app.state::<AppState>();
    let s = state.server.status();
    StatusView {
        state: s.state,
        message: s.message,
        port: s.port,
        local_url: local_url(s.port),
        lan_url: server::lan_ip().map(|ip| format!("http://{ip}:{}", s.port)),
        data_dir: state.data_dir.display().to_string(),
        log_file: state.log_dir.join("server.log").display().to_string(),
        version: app.package_info().version.to_string(),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
    }
}

#[tauri::command]
fn open_plinthio(app: AppHandle) {
    open_in_browser(&app);
}

#[tauri::command]
fn open_data_folder(app: AppHandle) -> Result<(), String> {
    let dir = app.state::<AppState>().data_dir.clone();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    app.opener().open_path(dir.display().to_string(), None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_logs(app: AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let log = state.log_dir.join("server.log");
    if log.is_file() {
        app.opener().reveal_item_in_dir(&log).map_err(|e| e.to_string())
    } else {
        fs::create_dir_all(&state.log_dir).map_err(|e| e.to_string())?;
        app.opener().open_path(state.log_dir.display().to_string(), None::<&str>).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let launcher = app.autolaunch();
    if enabled {
        launcher.enable().map_err(|e| e.to_string())?;
    } else {
        launcher.disable().map_err(|e| e.to_string())?;
    }
    Ok(launcher.is_enabled().unwrap_or(enabled))
}

#[tauri::command]
fn set_port(app: AppHandle, port: u16) -> Result<(), String> {
    if port < 1024 {
        return Err("Choose a port from 1024 to 65535.".into());
    }
    let state = app.state::<AppState>();
    {
        let mut settings = state.settings.lock().unwrap();
        settings.port = port;
        save_settings(&state.base, &settings)?;
    }
    state.server.set_port(port);
    Ok(())
}

#[tauri::command]
fn restart_server(app: AppHandle) {
    app.state::<AppState>().server.restart();
}

fn tray_label(state: State, port: u16, message: &str) -> String {
    match state {
        State::Running => format!("Running on port {port}"),
        State::Starting => "Starting…".into(),
        State::Stopping => "Stopping…".into(),
        State::Stopped => "Stopped".into(),
        State::Error => {
            if message.contains("already in use") {
                format!("Port {port} is in use")
            } else {
                "Stopped: see Server settings".into()
            }
        }
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let status_item = MenuItem::with_id(app, "status", "Starting…", false, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open Plinthio", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Server settings…", true, None::<&str>)?;
    let restart = MenuItem::with_id(app, "restart", "Restart server", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Plinthio Server", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &status_item,
            &PredefinedMenuItem::separator(app)?,
            &open,
            &settings,
            &restart,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Plinthio Server")
        .menu(&menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => open_in_browser(app),
            "settings" => show_window(app),
            "restart" => app.state::<AppState>().server.restart(),
            "quit" => app.exit(0),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;

    // Keep the status line in the menu current.
    let handle = app.clone();
    thread::spawn(move || {
        let mut last = String::new();
        loop {
            let s = handle.state::<AppState>().server.status();
            let label = tray_label(s.state, s.port, &s.message);
            if label != last {
                let _ = status_item.set_text(&label);
                last = label;
            }
            thread::sleep(Duration::from_secs(2));
        }
    });
    Ok(())
}

fn resolve_paths(app: &AppHandle, data_dir: PathBuf, log_dir: PathBuf) -> tauri::Result<Paths> {
    let res = app.path().resource_dir()?.join("server");
    let windows = cfg!(windows);
    let tools = res.join("tools");
    let mut tool_dirs = vec![tools.join("bin")];
    if windows {
        tool_dirs.push(tools.join("poppler"));
    }
    Ok(Paths {
        node: res.join("node").join(if windows { "node.exe" } else { "node" }),
        entry: res.join("app").join("backend").join("src").join("index.js"),
        backend_dir: res.join("app").join("backend"),
        tool_dirs,
        seven_zip: tools.join("bin").join(if windows { "7zr.exe" } else { "7zz" }),
        data_dir,
        log_dir,
        media_root: app.path().home_dir()?,
        tmdb_key_file: res.join("builtin-tmdb-key"),
    })
}

pub fn run() {
    let app = tauri::Builder::default()
        // A second launch (double-clicking the app again) shows the settings window instead.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if !args.iter().any(|a| a == BACKGROUND_ARG) {
                show_window(app);
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![BACKGROUND_ARG]),
        ))
        .invoke_handler(tauri::generate_handler![
            status,
            open_plinthio,
            open_data_folder,
            open_logs,
            set_autostart,
            set_port,
            restart_server
        ])
        .setup(|app| {
            // A menu bar app: no Dock icon on macOS.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let handle = app.handle().clone();
            // ~/Library/Application Support/Plinthio Server, or %LOCALAPPDATA%\Plinthio Server.
            let base = app.path().local_data_dir()?.join("Plinthio Server");
            let first_run = !settings_file(&base).exists();
            let settings = load_settings(&base);
            let _ = save_settings(&base, &settings);
            let data_dir = base.join("data");
            let log_dir = base.join("logs");
            let paths = resolve_paths(&handle, data_dir.clone(), log_dir.clone())?;
            let server = Server::start(paths, settings.port);
            app.manage(AppState {
                server,
                base,
                data_dir,
                log_dir,
                settings: Mutex::new(settings),
            });
            build_tray(&handle)?;

            let background = std::env::args().any(|a| a == BACKGROUND_ARG);
            if !background {
                show_window(&handle);
            }
            // The first time, open Plinthio's setup page as soon as the server answers.
            if first_run && !background {
                let opened = AtomicBool::new(false);
                thread::spawn(move || {
                    let deadline = Instant::now() + Duration::from_secs(90);
                    while Instant::now() < deadline && !opened.load(Ordering::Relaxed) {
                        if handle.state::<AppState>().server.status().state == State::Running {
                            opened.store(true, Ordering::Relaxed);
                            open_in_browser(&handle);
                        }
                        thread::sleep(Duration::from_millis(500));
                    }
                });
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the server running; Quit is in the menu.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while starting Plinthio Server");

    app.run(|app, event| match event {
        // Only Quit (an explicit exit code) ends the app, not closing its last window.
        RunEvent::ExitRequested { api, code, .. } if code.is_none() => api.prevent_exit(),
        RunEvent::Exit => app.state::<AppState>().server.shutdown(),
        _ => {}
    });
}
