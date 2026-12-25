//! Runs the bundled Plinthio server (Node + backend) as a child process and keeps it running:
//! starts it, restarts it when it stops unexpectedly (with a back-off, giving up after five
//! crashes in two minutes), watches /api/health, and stops it cleanly.
//!
//! A clean stop closes the child's stdin: the server (PLINTHIO_STOP_ON_STDIN_CLOSE=1) treats
//! that like SIGTERM, closes its database and exits. Windows has no SIGTERM, and if this app is
//! killed the pipe closes as well, so the server never outlives the app and holds the port.

use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const LOG_LIMIT: u64 = 10 * 1024 * 1024;
const STOP_TIMEOUT: Duration = Duration::from_secs(10);
const CRASH_WINDOW: Duration = Duration::from_secs(120);
const MAX_CRASHES: usize = 5;

#[derive(Clone, Copy, Serialize, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Starting,
    Running,
    Stopping,
    Stopped,
    Error,
}

#[derive(Clone, Serialize, Debug)]
pub struct Status {
    pub state: State,
    pub message: String,
    pub port: u16,
}

/// Where everything is: the bundled programs (read-only, inside the app) and this
/// computer's data and log folders.
#[derive(Clone)]
pub struct Paths {
    pub node: PathBuf,
    pub entry: PathBuf,
    pub backend_dir: PathBuf,
    pub tool_dirs: Vec<PathBuf>,
    pub seven_zip: PathBuf,
    pub data_dir: PathBuf,
    pub log_dir: PathBuf,
    pub media_root: PathBuf,
    /// The release build's built-in TMDB key file, if it has one.
    pub tmdb_key_file: PathBuf,
}

enum Control {
    Restart,
    SetPort(u16),
    Shutdown(mpsc::Sender<()>),
}

pub struct Server {
    tx: Mutex<mpsc::Sender<Control>>,
    status: Arc<Mutex<Status>>,
}

impl Server {
    pub fn start(paths: Paths, port: u16) -> Server {
        let (tx, rx) = mpsc::channel();
        let status = Arc::new(Mutex::new(Status {
            state: State::Starting,
            message: String::new(),
            port,
        }));
        let shared = status.clone();
        thread::Builder::new()
            .name("plinthio-supervisor".into())
            .spawn(move || supervise(paths, port, rx, shared))
            .expect("could not start the supervisor thread");
        Server { tx: Mutex::new(tx), status }
    }

    pub fn status(&self) -> Status {
        self.status.lock().unwrap().clone()
    }

    pub fn restart(&self) {
        let _ = self.tx.lock().unwrap().send(Control::Restart);
    }

    pub fn set_port(&self, port: u16) {
        let _ = self.tx.lock().unwrap().send(Control::SetPort(port));
    }

    /// Stops the server and waits (up to STOP_TIMEOUT plus a little) for it to be gone.
    pub fn shutdown(&self) {
        let (done_tx, done_rx) = mpsc::channel();
        if self.tx.lock().unwrap().send(Control::Shutdown(done_tx)).is_ok() {
            let _ = done_rx.recv_timeout(STOP_TIMEOUT + Duration::from_secs(5));
        }
    }
}

fn set(status: &Arc<Mutex<Status>>, state: State, message: impl Into<String>, port: u16) {
    let mut s = status.lock().unwrap();
    s.state = state;
    s.message = message.into();
    s.port = port;
}

fn supervise(paths: Paths, mut port: u16, rx: mpsc::Receiver<Control>, status: Arc<Mutex<Status>>) {
    let mut child: Option<Child> = None;
    let mut crashes: Vec<Instant> = Vec::new();
    let mut next_start: Option<Instant> = Some(Instant::now());
    let mut healthy = false;
    let mut last_check = Instant::now();

    loop {
        match rx.recv_timeout(Duration::from_millis(500)) {
            Ok(Control::Restart) => {
                set(&status, State::Stopping, "", port);
                stop(&mut child);
                crashes.clear();
                healthy = false;
                next_start = Some(Instant::now());
            }
            Ok(Control::SetPort(p)) => {
                set(&status, State::Stopping, "", port);
                stop(&mut child);
                port = p;
                crashes.clear();
                healthy = false;
                next_start = Some(Instant::now());
            }
            Ok(Control::Shutdown(done)) => {
                set(&status, State::Stopping, "", port);
                stop(&mut child);
                set(&status, State::Stopped, "", port);
                let _ = done.send(());
                return;
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => {
                stop(&mut child);
                return;
            }
        }

        let now = Instant::now();

        // Did it stop by itself?
        let exited = match child.as_mut() {
            Some(c) => match c.try_wait() {
                Ok(Some(code)) => Some(code),
                _ => None,
            },
            None => None,
        };
        if let Some(code) = exited {
            child = None;
            healthy = false;
            crashes.push(now);
            crashes.retain(|t| now.duration_since(*t) < CRASH_WINDOW);
            log_line(&paths, &format!("Plinthio stopped unexpectedly ({code})"));
            if crashes.len() >= MAX_CRASHES {
                set(
                    &status,
                    State::Error,
                    "Plinthio keeps stopping. Open the log to see why, then choose Restart.",
                    port,
                );
                next_start = None;
            } else {
                let delay = Duration::from_secs(1 << crashes.len().min(5));
                set(&status, State::Starting, format!("Plinthio stopped ({code}). Starting it again…"), port);
                next_start = Some(now + delay);
            }
        }

        if child.is_none() {
            if let Some(at) = next_start {
                if now >= at {
                    next_start = None;
                    match spawn(&paths, port) {
                        Ok(c) => {
                            child = Some(c);
                            set(&status, State::Starting, "", port);
                            last_check = now;
                        }
                        Err(message) => {
                            log_line(&paths, &message);
                            set(&status, State::Error, message, port);
                        }
                    }
                }
            }
        }

        if child.is_some() {
            let every = if healthy { Duration::from_secs(10) } else { Duration::from_secs(1) };
            if now.duration_since(last_check) >= every {
                last_check = now;
                let ok = health(port);
                if ok != healthy {
                    healthy = ok;
                    if ok {
                        set(&status, State::Running, "", port);
                    } else {
                        set(&status, State::Starting, "Plinthio isn't answering yet…", port);
                    }
                }
            }
        }
    }
}

fn stop(child: &mut Option<Child>) {
    let Some(mut c) = child.take() else { return };
    // Closing stdin asks the server to stop (see the module comment).
    drop(c.stdin.take());
    let deadline = Instant::now() + STOP_TIMEOUT;
    while Instant::now() < deadline {
        if let Ok(Some(_)) = c.try_wait() {
            return;
        }
        thread::sleep(Duration::from_millis(100));
    }
    let _ = c.kill();
    let _ = c.wait();
}

fn timestamp() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn log_path(paths: &Paths) -> PathBuf {
    paths.log_dir.join("server.log")
}

fn log_line(paths: &Paths, line: &str) {
    let _ = fs::create_dir_all(&paths.log_dir);
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(log_path(paths)) {
        let _ = writeln!(f, "[plinthio-server-app {}] {}", timestamp(), line);
    }
}

fn port_free(port: u16) -> bool {
    TcpListener::bind((Ipv4Addr::UNSPECIFIED, port)).is_ok()
}

fn search_path(paths: &Paths) -> std::ffi::OsString {
    let mut dirs: Vec<PathBuf> = paths.tool_dirs.clone();
    if let Some(existing) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&existing));
    }
    // Apps started from Finder get a bare PATH; Homebrew tools (Calibre via brew, say) live here.
    #[cfg(target_os = "macos")]
    for extra in ["/opt/homebrew/bin", "/usr/local/bin"] {
        dirs.push(PathBuf::from(extra));
    }
    std::env::join_paths(dirs).unwrap_or_default()
}

/// Calibre's converter, where its installer puts it, for MOBI/AZW3/FB2 books.
fn calibre() -> Option<PathBuf> {
    let candidates: Vec<PathBuf> = if cfg!(target_os = "macos") {
        vec![PathBuf::from("/Applications/calibre.app/Contents/MacOS/ebook-convert")]
    } else if cfg!(windows) {
        let mut v = vec![];
        for var in ["ProgramFiles", "ProgramFiles(x86)"] {
            if let Some(base) = std::env::var_os(var) {
                v.push(PathBuf::from(base).join("Calibre2").join("ebook-convert.exe"));
            }
        }
        v
    } else {
        vec![]
    };
    candidates.into_iter().find(|p| p.is_file())
}

fn spawn(paths: &Paths, port: u16) -> Result<Child, String> {
    if !paths.node.is_file() || !paths.entry.is_file() {
        return Err("This copy of Plinthio Server is incomplete. Reinstall it.".into());
    }
    if !port_free(port) {
        return Err(format!(
            "Port {port} is already in use by another program. Choose a different port below."
        ));
    }
    fs::create_dir_all(&paths.data_dir).map_err(|e| format!("Could not create the data folder: {e}"))?;
    fs::create_dir_all(&paths.log_dir).map_err(|e| format!("Could not create the log folder: {e}"))?;

    let log = log_path(paths);
    if fs::metadata(&log).map(|m| m.len() > LOG_LIMIT).unwrap_or(false) {
        let _ = fs::rename(&log, paths.log_dir.join("server.log.1"));
    }
    let mut out = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log)
        .map_err(|e| format!("Could not open the log: {e}"))?;
    let _ = writeln!(out, "\n[plinthio-server-app {}] Starting Plinthio on port {port}", timestamp());
    let err = out.try_clone().map_err(|e| format!("Could not open the log: {e}"))?;

    let mut cmd = Command::new(&paths.node);
    cmd.arg(&paths.entry)
        .current_dir(&paths.backend_dir)
        .env("NODE_ENV", "production")
        .env("PORT", port.to_string())
        .env("HOST", "0.0.0.0")
        .env("DATA_DIR", &paths.data_dir)
        .env("MEDIA_ROOT", &paths.media_root)
        .env("PLINTHIO_INSTALL", "app")
        .env("PLINTHIO_STOP_ON_STDIN_CLOSE", "1")
        .env("PLINTHIO_7Z_BIN", &paths.seven_zip)
        .env("PATH", search_path(paths))
        .stdin(Stdio::piped())
        .stdout(Stdio::from(out))
        .stderr(Stdio::from(err));
    if let Some(converter) = calibre() {
        cmd.env("EBOOK_CONVERT_PATH", converter);
    }
    if let Ok(key) = fs::read_to_string(&paths.tmdb_key_file) {
        if !key.trim().is_empty() {
            cmd.env("PLINTHIO_BUILTIN_TMDB_KEY", key.trim());
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn().map_err(|e| format!("Could not start Plinthio: {e}"))
}

/// True when the server answers /api/health on this computer.
pub fn health(port: u16) -> bool {
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let Ok(mut stream) = TcpStream::connect_timeout(&addr, Duration::from_secs(1)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(3)));
    if stream
        .write_all(b"GET /api/health HTTP/1.0\r\nHost: localhost\r\nConnection: close\r\n\r\n")
        .is_err()
    {
        return false;
    }
    let mut body = String::new();
    let _ = stream.take(64 * 1024).read_to_string(&mut body);
    body.starts_with("HTTP/1.1 200") && body.contains("\"healthy\"")
}

/// This computer's address on the home network, for the "on your other devices" link. A UDP
/// "connect" sends nothing; it only asks the system which interface would be used.
pub fn lan_ip() -> Option<String> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    let ip = socket.local_addr().ok()?.ip();
    if ip.is_loopback() || ip.is_unspecified() {
        None
    } else {
        Some(ip.to_string())
    }
}
