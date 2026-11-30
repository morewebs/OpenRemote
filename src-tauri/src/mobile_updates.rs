//! The Android nightly updater. The console can request a check or install
//! a named nightly; only the native plugin chooses what to download.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{Manager, State, Wry};

pub struct NightlyUpdates(PluginHandle<Wry>);

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("nightly-updates")
        .setup(|app, api| {
            let handle =
                api.register_android_plugin("space.moreweb.openremote", "NightlyUpdatePlugin")?;
            app.manage(NightlyUpdates(handle));
            Ok(())
        })
        .build()
}

#[derive(Deserialize, Serialize)]
pub struct Check {
    version: Option<String>,
}

#[tauri::command]
pub async fn android_nightly_update_check(
    updates: State<'_, NightlyUpdates>,
) -> Result<Option<Check>, String> {
    let result = updates
        .0
        .run_mobile_plugin_async::<Check>("check", ())
        .await
        .map_err(|error| error.to_string())?;
    Ok(result.version.is_some().then_some(result))
}

#[tauri::command]
pub async fn android_nightly_update_install(
    updates: State<'_, NightlyUpdates>,
    version: String,
) -> Result<Value, String> {
    updates
        .0
        .run_mobile_plugin_async("install", json!({ "version": version }))
        .await
        .map_err(|error| error.to_string())
}
