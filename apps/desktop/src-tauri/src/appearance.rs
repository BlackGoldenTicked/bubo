/**
 * @purpose Persist and apply the user's chosen application icon.
 * @role    Native layer behind the `app_icons` and `set_app_icon` Tauri commands.
 * @deps    Tauri app paths and resource dir, objc2-app-kit NSApplication/NSWorkspace/NSImage, base64.
 * @gotcha  `setApplicationIconImage` only re-skins the running process; a quit drops it. Persistence
 *          needs the icon on the bundle itself, so the choice is also written with
 *          `NSWorkspace.setIcon(_:forFile:)` — the same "Icon\r" custom icon Finder's Get Info pastes,
 *          which lands in the bundle and invalidates the ad-hoc code signature (macOS still launches
 *          the app, but `codesign -v` reports detritus). The gallery is read from the bundled
 *          `app-icons` resources instead of a generated manifest, so adding a PNG there is enough to
 *          ship a new icon. In dev the resources are not staged next to the binary, so the source
 *          tree is used as a fallback, and there is no bundle to write an icon onto.
 */

use std::fs;
use std::path::PathBuf;

use base64::Engine as _;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

const SETTINGS_FILE: &str = "appearance.json";
const ICONS_DIR: &str = "app-icons";
const THUMBS_DIR: &str = "thumbs";
/// Finder's marker for a custom icon pasted onto a bundle; its presence means the icon is already
/// baked into the app, so a launch does not have to write it again.
const CUSTOM_ICON_MARKER: &str = "Icon\r";

fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_config_dir().ok()?;
    let _ = fs::create_dir_all(&dir);
    Some(dir.join(SETTINGS_FILE))
}

fn icons_dir(app: &AppHandle) -> Option<PathBuf> {
    let bundled = app.path().resource_dir().ok()?.join(ICONS_DIR);
    if bundled.is_dir() {
        return Some(bundled);
    }
    // `pnpm dev` runs the binary from target/debug without staged resources.
    let source = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../resources").join(ICONS_DIR);
    source.is_dir().then_some(source)
}

fn icon_ids(app: &AppHandle) -> Vec<String> {
    let Some(dir) = icons_dir(app) else {
        return Vec::new();
    };
    let mut ids: Vec<String> = fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .filter_map(|entry| {
                    let path = entry.path();
                    if !path.is_file() || path.extension().and_then(|value| value.to_str()) != Some("png") {
                        return None;
                    }
                    path.file_stem().and_then(|value| value.to_str()).map(str::to_string)
                })
                .collect()
        })
        .unwrap_or_default();
    ids.sort();
    ids
}

fn stored_icon(app: &AppHandle) -> Option<String> {
    let path = settings_path(app)?;
    let raw = fs::read_to_string(path).ok()?;
    let value: Value = serde_json::from_str(&raw).ok()?;
    value
        .get("appIcon")
        .and_then(Value::as_str)
        .map(str::to_string)
        .filter(|id| icon_ids(app).iter().any(|candidate| candidate == id))
}

fn store_icon(app: &AppHandle, id: Option<&str>) -> Result<(), String> {
    let path = settings_path(app).ok_or("无法定位应用配置目录")?;
    let payload = json!({ "appIcon": id });
    fs::write(&path, payload.to_string()).map_err(|error| format!("写入图标设置失败：{error}"))
}

/// Apply `id` to the running process; `None` restores the bundle icon.
fn apply_icon(app: &AppHandle, id: Option<String>) -> Result<(), String> {
    let path = match &id {
        Some(id) => {
            let file = icons_dir(app)
                .ok_or("缺少 app-icons 资源目录")?
                .join(format!("{id}.png"));
            if !file.is_file() {
                return Err(format!("找不到图标资源：{id}"));
            }
            Some(file)
        }
        None => None,
    };

    #[cfg(target_os = "macos")]
    {
        let handle = app.clone();
        handle
            .run_on_main_thread(move || {
                macos::set_icon(path.as_deref());
            })
            .map_err(|error| format!("切换图标失败：{error}"))?;
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        return Err("应用图标切换目前仅在 macOS 上可用".into());
    }

    #[cfg(target_os = "macos")]
    Ok(())
}

/// The `.app` this process runs from; `None` for an unbundled `tauri dev` binary.
fn bundle_root() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    // …/bubo.app/Contents/MacOS/bubo
    let bundle = exe.parent()?.parent()?.parent()?;
    (bundle.extension()? == "app").then(|| bundle.to_path_buf())
}

/// Write (or clear) the icon baked into the app bundle itself, which is what survives a quit.
fn write_bundle_icon(app: &AppHandle, id: Option<&str>) {
    let Some(bundle) = bundle_root() else {
        return;
    };
    let path = id.and_then(|id| icons_dir(app).map(|dir| dir.join(format!("{id}.png"))));

    #[cfg(target_os = "macos")]
    macos::set_bundle_icon(&bundle, path.as_deref());
}

/// Re-apply the stored choice at launch so the Dock never falls back to the bundle icon.
pub fn restore_icon(app: &AppHandle) {
    let Some(id) = stored_icon(app) else {
        return;
    };
    match apply_icon(app, Some(id.clone())) {
        Ok(()) => eprintln!("[bubo] app icon restored: {id}"),
        Err(error) => eprintln!("[bubo] app icon not restored: {error}"),
    }
    // An app update replaces the bundle and drops the pasted icon; re-bake it on first launch.
    if let Some(bundle) = bundle_root() {
        if !bundle.join(CUSTOM_ICON_MARKER).is_file() {
            write_bundle_icon(app, Some(&id));
        }
    }
}

#[tauri::command]
pub fn app_icons(app: AppHandle) -> Value {
    let dir = icons_dir(&app);
    let icons: Vec<Value> = icon_ids(&app)
        .into_iter()
        .map(|id| {
            let thumb = dir
                .as_ref()
                .and_then(|dir| fs::read(dir.join(THUMBS_DIR).join(format!("{id}.png"))).ok())
                .map(|bytes| {
                    format!(
                        "data:image/png;base64,{}",
                        base64::engine::general_purpose::STANDARD.encode(bytes)
                    )
                })
                .unwrap_or_default();
            json!({ "id": id, "thumb": thumb })
        })
        .collect();

    json!({ "current": stored_icon(&app), "icons": icons })
}

#[tauri::command]
pub fn set_app_icon(app: AppHandle, id: Option<String>) -> Result<(), String> {
    apply_icon(&app, id.clone())?;
    write_bundle_icon(&app, id.as_deref());
    store_icon(&app, id.as_deref())
}

#[cfg(target_os = "macos")]
mod macos {
    use std::path::Path;

    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{
        NSApplication, NSImage, NSWorkspace, NSWorkspaceIconCreationOptions,
    };
    use objc2_foundation::NSString;

    /// Runs on the main thread; a missing or unreadable file clears the custom icon.
    pub fn set_icon(path: Option<&Path>) {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let Some(path) = path else {
            let application = NSApplication::sharedApplication(mtm);
            unsafe { application.setApplicationIconImage(None) };
            return;
        };
        let ns_path = NSString::from_str(path.to_string_lossy().as_ref());
        let Some(image) = NSImage::initWithContentsOfFile(NSImage::alloc(), &ns_path) else {
            // Silent here would leave the Dock on the previous icon with no trace.
            eprintln!("[bubo] app icon image unreadable: {}", path.display());
            return;
        };
        let application = NSApplication::sharedApplication(mtm);
        unsafe { application.setApplicationIconImage(Some(&image)) };
    }

    /// Paste (or clear) the Finder custom icon on the bundle so it outlives the process.
    pub fn set_bundle_icon(bundle: &Path, path: Option<&Path>) {
        let image = path.and_then(|path| {
            let ns_path = NSString::from_str(path.to_string_lossy().as_ref());
            NSImage::initWithContentsOfFile(NSImage::alloc(), &ns_path)
        });
        let target = NSString::from_str(bundle.to_string_lossy().as_ref());
        let written = NSWorkspace::sharedWorkspace().setIcon_forFile_options(
            image.as_deref(),
            &target,
            NSWorkspaceIconCreationOptions::empty(),
        );
        if !written {
            eprintln!("[bubo] app icon could not be written into the bundle");
        }
    }
}
