//! The harness registry: what's installed and how to drive it. Probing is
//! data-driven per harness crate; e2e injects fixture binaries through the
//! overrides map so every test drives the real spawn path.

use std::collections::HashMap;
use std::path::PathBuf;

use openremote_core::Harness;
use openremote_core::model::PermissionWord;
use openremote_harness::{
    DriverError, DriverEvent, ModelDescriptor, Prompt, Resolution, SessionSettings, SpawnOptions,
};
use serde_json::Value;
use tokio::sync::mpsc;

use crate::plugin_driver::{self, PluginDriver};
use crate::plugins::HarnessSpec;

// The harness-neutral answer semantics live with the driver vocabulary;
// the per-harness filling happens in `SessionDriver::answer` below.
pub use openremote_harness::AnswerOutcome;

/// One harness's driving backend: the resolved CLI plus the spawn it fronts.
#[derive(Clone)]
pub enum Backend {
    Claude(openremote_claude::Resolution),
    Codex(openremote_codex::Resolution),
    Grok(openremote_grok::Resolution),
    Pi(openremote_pi::Resolution),
    Opencode(openremote_opencode::Resolution),
    Agy(openremote_agy::Resolution),
    /// A harness an installed plugin provides. Its spec names the driver to
    /// spawn; the plugin owns everything the driver does.
    Plugin(Box<PluginBackend>),
}

/// The plugin side of a backend: the harness spec, as the plugin declared it.
#[derive(Clone)]
pub struct PluginBackend {
    pub spec: HarnessSpec,
}

/// A live session's driver, dispatch-only - every method reaches the
/// concrete driver behind the same vocabulary.
pub enum SessionDriver {
    Claude(openremote_claude::Driver),
    Codex(openremote_codex::Driver),
    Grok(openremote_grok::Driver),
    Pi(openremote_pi::Driver),
    Opencode(openremote_opencode::Driver),
    Agy(openremote_agy::Driver),
    Plugin(PluginDriver),
}

impl SessionDriver {
    /// Whether the chat's MCP servers ride this harness (claude's
    /// `--mcp-config`, codex's config overrides) - OpenRemote's own tools,
    /// the browser's among them, with them.
    pub fn rides_mcp(&self) -> bool {
        match self {
            SessionDriver::Claude(_) | SessionDriver::Codex(_) => true,
            // A plugin driver says so in its manifest (`"mcp": true`).
            SessionDriver::Plugin(driver) => driver.rides_mcp(),
            _ => false,
        }
    }

    /// One message with its pictures. A harness that reads no pictures
    /// refuses a message that carries some (each driver says so in its
    /// own name).
    pub async fn send_prompt(&mut self, prompt: &Prompt) -> Result<(), DriverError> {
        match self {
            SessionDriver::Claude(driver) => driver.send_prompt(prompt).await,
            SessionDriver::Codex(driver) => driver.send_prompt(prompt).await,
            SessionDriver::Grok(driver) => driver.send_prompt(prompt).await,
            SessionDriver::Pi(driver) => driver.send_prompt(prompt).await,
            SessionDriver::Opencode(driver) => driver.send_prompt(prompt).await,
            SessionDriver::Agy(driver) => driver.send_prompt(prompt).await,
            // The plugin contract's prompt carries words alone.
            SessionDriver::Plugin(driver) => {
                driver.send_prompt(prompt.text_only("This app")?).await
            }
        }
    }

    /// Whether this harness reads its pictures from files rather than
    /// from the message's own bytes (codex's `localImage` items).
    pub fn reads_image_files(&self) -> bool {
        matches!(self, SessionDriver::Codex(_))
    }

    /// Apply a live model, effort, or fast change in the harness's own
    /// words. A harness with no wire for a field says so - the console
    /// does not render that control.
    pub async fn apply_settings(&mut self, settings: &SessionSettings) -> Result<(), DriverError> {
        match self {
            // Claude's own slash commands (`/model`, `/effort`, `/fast`)
            // ride the user-message wire; the fresh init frame confirms.
            SessionDriver::Claude(driver) => driver.apply_settings(settings).await,
            // Codex's own wire is thread/settings/update - a turn/start
            // override is ignored once the thread adopted a model.
            SessionDriver::Codex(driver) => driver.apply_settings(settings).await,
            // OpenCode v2 switches the live session's model. v1, and
            // effort or fast, still answer with the start-time error so
            // the supervisor can restart the process onto the stored word.
            SessionDriver::Opencode(driver) => driver.apply_settings(settings).await,
            // Grok and Antigravity take model and effort on the process
            // that starts the chat. A running process has no wire for a
            // change; the supervisor restarts it onto the stored word.
            SessionDriver::Grok(_) | SessionDriver::Agy(_) => Err(DriverError::Harness(
                "this harness applies model and effort when the chat starts - stop it and resume to change them".into(),
            )),
            SessionDriver::Pi(driver) => driver.apply_settings(settings).await,
            // The seam has no live-settings wire in v1: a plugin applies its
            // stored facts when the chat starts, and the supervisor restarts
            // a stopped chat onto a changed word.
            SessionDriver::Plugin(driver) => driver.apply_settings(settings).await,
        }
    }

    /// One of the App's own commands through its protocol (slash.rs routes
    /// `driver`). An App with no such call says so; the tables only route
    /// a command here for an App whose driver answers it.
    pub async fn run_command(
        &mut self,
        action: &str,
        args: &str,
    ) -> Result<openremote_harness::CommandRun, DriverError> {
        match self {
            SessionDriver::Codex(driver) => driver.run_command(action, args).await,
            SessionDriver::Opencode(driver) => driver.run_command(action, args).await,
            SessionDriver::Pi(driver) => driver.run_command(action, args).await,
            _ => Err(DriverError::Harness(format!(
                "this App has no call for /{action} here"
            ))),
        }
    }

    pub async fn interrupt(&mut self) -> Result<(), DriverError> {
        match self {
            SessionDriver::Claude(driver) => driver.interrupt().await,
            SessionDriver::Codex(driver) => driver.interrupt().await,
            SessionDriver::Grok(driver) => driver.interrupt().await,
            SessionDriver::Pi(driver) => driver.interrupt().await,
            SessionDriver::Opencode(driver) => driver.interrupt().await,
            SessionDriver::Agy(driver) => driver.interrupt().await,
            SessionDriver::Plugin(driver) => driver.interrupt().await,
        }
    }

    pub async fn answer(
        &mut self,
        harness_ref: &str,
        choice: &str,
        request: &Value,
        tool_name: Option<&str>,
    ) -> Result<AnswerOutcome, DriverError> {
        match self {
            SessionDriver::Claude(driver) => {
                driver.answer(harness_ref, choice, request).await?;
                // Claude's control protocol offers allow/deny per request
                // only - its own session-scoped grants live in its TUI, not
                // on this wire.
                Ok(AnswerOutcome::default())
            }
            SessionDriver::Codex(driver) => {
                driver.answer(harness_ref, choice, request).await?;
                // Codex's own semantics (schema): decline continues the
                // turn, cancel interrupts it, acceptForSession grants the
                // tool for the session.
                Ok(AnswerOutcome {
                    interrupts_turn: choice == "cancel",
                    session_grant: (choice == "acceptForSession")
                        .then(|| tool_name.unwrap_or("tool").to_string()),
                })
            }
            SessionDriver::Grok(driver) => {
                driver.answer(harness_ref, choice, request).await?;
                Ok(AnswerOutcome::default())
            }
            SessionDriver::Pi(driver) => {
                driver.answer(harness_ref, choice, request).await?;
                Ok(AnswerOutcome::default())
            }
            SessionDriver::Opencode(driver) => {
                driver.answer(harness_ref, choice, request).await?;
                // OpenCode's own words: `always` grants the action for the
                // session.
                Ok(AnswerOutcome {
                    interrupts_turn: false,
                    session_grant: (choice == "always")
                        .then(|| tool_name.unwrap_or("tool").to_string()),
                })
            }
            SessionDriver::Agy(driver) => {
                driver.answer(harness_ref, choice, request).await?;
                Ok(AnswerOutcome::default())
            }
            // The driver's own ask named which choices end the turn and
            // which grant the tool for the chat.
            SessionDriver::Plugin(driver) => {
                driver.answer(harness_ref, choice, request, tool_name).await
            }
        }
    }

    pub async fn shutdown(&mut self) -> Result<Option<i32>, DriverError> {
        match self {
            SessionDriver::Claude(driver) => driver.shutdown().await,
            SessionDriver::Codex(driver) => driver.shutdown().await,
            SessionDriver::Grok(driver) => driver.shutdown().await,
            SessionDriver::Pi(driver) => driver.shutdown().await,
            SessionDriver::Opencode(driver) => driver.shutdown().await,
            SessionDriver::Agy(driver) => driver.shutdown().await,
            SessionDriver::Plugin(driver) => driver.shutdown().await,
        }
    }

    /// Whether this driver runs one process per prompt (grok and agy print
    /// mode) instead of steering one long-lived process: a second prompt
    /// while the turn is open would spawn a second process, replace the
    /// first Child un-killed, and interleave two turns' frames under the
    /// newest turn number. The supervisor gates prompts on this flag - the
    /// driver advertises its own semantics, so no call site matches
    /// harness ids.
    pub fn per_prompt_process(&self) -> bool {
        match self {
            SessionDriver::Grok(_) | SessionDriver::Agy(_) => true,
            // A plugin's manifest says; one prompt at a time unless it says
            // otherwise.
            SessionDriver::Plugin(driver) => driver.per_prompt_process(),
            _ => false,
        }
    }

    /// Whether a message sent while a turn is working lands inside that
    /// turn: the harness folds it into the run in progress and closes the
    /// whole thing with one result. Claude does (seen live on 2.1.300);
    /// codex does by design (`turn/steer`); pi does with the
    /// `streamingBehavior: "steer"` its driver puts on every prompt, which
    /// queues the message into the run, and the run settles once (read in
    /// pi 1.4.0's rpc docs and its own prompt code, not yet on a live run).
    /// The supervisor files such a message under the running turn instead
    /// of opening a new one that would never complete. Opencode stays out
    /// until its own mid-turn behavior is verified on a real install.
    pub fn steers_mid_turn(&self) -> bool {
        match self {
            SessionDriver::Claude(_) | SessionDriver::Codex(_) | SessionDriver::Pi(_) => true,
            SessionDriver::Plugin(driver) => driver.steers_mid_turn(),
            _ => false,
        }
    }
}

impl Backend {
    /// Codex's spawn runs its app-server handshake before returning; the
    /// claude transport boots without one. Both land on the same shape.
    pub async fn spawn(
        &self,
        opts: SpawnOptions,
    ) -> Result<(SessionDriver, mpsc::Receiver<DriverEvent>), DriverError> {
        if let Some(endpoint) = opts.endpoint.as_ref() {
            let supported = matches!(self, Backend::Claude(_)) && endpoint.harness == "claude";
            if !supported {
                return Err(DriverError::Harness(
                    "custom endpoints are not available for this harness yet".to_string(),
                ));
            }
        }
        match self {
            Backend::Claude(resolution) => {
                let (driver, rx) = openremote_claude::Driver::spawn(resolution, opts)?;
                Ok((SessionDriver::Claude(driver), rx))
            }
            Backend::Codex(resolution) => {
                let (driver, rx) = openremote_codex::Driver::spawn(resolution, opts).await?;
                Ok((SessionDriver::Codex(driver), rx))
            }
            Backend::Grok(resolution) => {
                let (driver, rx) = openremote_grok::Driver::spawn(resolution, opts)?;
                Ok((SessionDriver::Grok(driver), rx))
            }
            Backend::Pi(resolution) => {
                let (driver, rx) = openremote_pi::Driver::spawn(resolution, opts).await?;
                Ok((SessionDriver::Pi(driver), rx))
            }
            Backend::Opencode(resolution) => {
                let (driver, rx) = openremote_opencode::Driver::spawn(resolution, opts).await?;
                Ok((SessionDriver::Opencode(driver), rx))
            }
            Backend::Agy(resolution) => {
                let (driver, rx) = openremote_agy::Driver::spawn(resolution, opts)?;
                Ok((SessionDriver::Agy(driver), rx))
            }
            Backend::Plugin(plugin) => {
                let (driver, rx) = PluginDriver::spawn(&plugin.spec, opts).await?;
                Ok((SessionDriver::Plugin(driver), rx))
            }
        }
    }

    /// The models this harness advertises, in its own words, with the
    /// probe's failure kept apart from the answer. `Ok(None)` = the
    /// harness doesn't advertise through us (a real answer; the console's
    /// slot stays reserved); `Ok(Some(list))` = the probe answered, an
    /// empty list included (the harness advertises no models); `Err` =
    /// the probe failed (not signed in, a CLI slow to boot, a spawn
    /// failure) - a non-fact the caller must not dress up as an empty
    /// advertisement, the same way `signed_in` keeps `None` for a probe
    /// that could not ask.
    /// What this harness offers a composer in `cwd`: its commands and its
    /// agents, in its own words, with the installed plugins loaded where
    /// it loads them. `Ok(None)` = the harness lists nothing through us
    /// before a chat runs (grok and Antigravity); their own commands still
    /// run when typed, and grok names them on each chat's init, which the
    /// composer keeps for the next ask in that folder.
    pub async fn commands(
        &self,
        cwd: &std::path::Path,
        plugin_dirs: &[PathBuf],
    ) -> Result<Option<openremote_harness::CommandCatalog>, DriverError> {
        match self {
            // The SDK's initialize handshake, run in the chat's folder with
            // the plugins as `--plugin-dir`.
            Backend::Claude(resolution) => {
                openremote_claude::driver::commands(resolution, cwd, plugin_dirs)
                    .await
                    .map(Some)
            }
            // Codex's own skills/list, without starting a thread.
            Backend::Codex(resolution) => {
                openremote_codex::commands(resolution, cwd).await.map(Some)
            }
            // Pi's own get_commands.
            Backend::Pi(resolution) => openremote_pi::commands(resolution, cwd).await.map(Some),
            // OpenCode's own GET /command and GET /agent.
            Backend::Opencode(resolution) => openremote_opencode::commands(resolution, cwd)
                .await
                .map(Some),
            // A plugin driver that declares `"commands": true` answers
            // `--commands <folder>`; any other lists nothing through us.
            Backend::Plugin(plugin) => plugin_driver::commands(&plugin.spec, cwd).await,
            Backend::Grok(_) | Backend::Agy(_) => Ok(None),
        }
    }

    /// Whether this harness loads the installed plugins today (claude, by
    /// `--plugin-dir`). The others show a plugin's commands dimmed until
    /// plugins reach every harness.
    pub fn runs_plugins(&self) -> bool {
        matches!(self, Backend::Claude(_))
    }

    /// Make the harness's own conversation `conversation` resumable from
    /// `folder`, the chat's new folder, where the harness can follow it
    /// there. `false` means it can't: the chat starts a fresh conversation
    /// in the new folder, seeded with the chat so far. Reads and copies
    /// files - run it off the async threads.
    pub fn follow_conversation(&self, conversation: &str, folder: &std::path::Path) -> bool {
        match self {
            // claude files conversations under the folder they ran in; a
            // copy in the new folder's directory is what `--resume` finds.
            Backend::Claude(_) => {
                openremote_claude::conversations::config_dir().is_some_and(|config| {
                    openremote_claude::conversations::carry(&config, conversation, folder).is_ok()
                })
            }
            // Codex keeps its threads in one place, and thread/resume
            // takes the chat's new folder as the thread's cwd.
            Backend::Codex(_) => true,
            // Pi keeps its sessions inside the chat's own folder (its
            // `--session-dir`), OpenCode files them by project, and grok's,
            // Antigravity's and a plugin harness's own storage is unknown
            // here: none of them is known to find a conversation from
            // another folder.
            Backend::Pi(_)
            | Backend::Opencode(_)
            | Backend::Grok(_)
            | Backend::Agy(_)
            | Backend::Plugin(_) => false,
        }
    }

    pub async fn models(&self) -> Result<Option<Vec<ModelDescriptor>>, DriverError> {
        match self {
            Backend::Claude(resolution) => {
                // The SDK's initialize handshake - its `models` array is the
                // list the CLI's own /model picker serves.
                openremote_claude::driver::models(resolution)
                    .await
                    .map(Some)
            }
            Backend::Codex(resolution) => openremote_codex::models(resolution).await.map(Some),
            // Grok's own cache of its models endpoint - its names, its
            // effort words. Grok refetches the cache; we read it. No
            // probe runs here, so there is no failure to keep apart.
            Backend::Grok(_) => Ok(Some(openremote_grok::config::catalog())),
            // Pi's model catalog needs a signed-in provider (`pi
            // --list-models` answers "No models available" here) - the
            // slot stays reserved until that probe is honest.
            Backend::Pi(_) => Ok(None),
            // OpenCode's GET /api/model. The pick word is provider/id;
            // the session reports id, which rides resolved_model.
            Backend::Opencode(resolution) => {
                openremote_opencode::models(resolution).await.map(Some)
            }
            // Antigravity's `agy models` prints its own catalog (TSV).
            Backend::Agy(resolution) => openremote_agy::driver::models(resolution).await.map(Some),
            // A plugin declares its catalog in the manifest, in the harness's
            // own words. `None` keeps the slot reserved.
            Backend::Plugin(plugin) => Ok(plugin.spec.models.clone()),
        }
    }

    /// The model a fresh chat on this harness will run, from the harness's
    /// own config - its words, replaced by the wire's first-turn truth.
    /// `None` = nothing honest to say pre-send (the slot stays reserved).
    pub fn default_model(&self) -> Option<(String, Option<String>)> {
        match self {
            // Claude's own priority chain (pick → env → settings.json →
            // default env), verified against its docs; the wire names the
            // session's model only at the first turn's init, so this reads
            // config alone. Where config is silent, the catalog's own
            // `default` alias is the fact - the console holds that catalog
            // and pins it as the create-time pick (a probe per create
            // would price every chat).
            Backend::Claude(_) => {
                openremote_claude::config::configured_model(None).map(|model| (model, None))
            }
            Backend::Codex(_) => None, // the thread/start echo at create is the fact
            // Grok's config.toml [models] table: default + its own effort.
            Backend::Grok(_) => openremote_grok::config::default_model(),
            Backend::Pi(_) => None, // get_state at create is the fact
            // OpenCode's /api/model is a catalog, not a current-model
            // answer (observed live) - nothing pre-send; the first
            // step-start reports the model.
            Backend::Opencode(_) => None,
            // Antigravity's own settings file - the same source its
            // banner shows, verbatim (the effort rides inside the name).
            Backend::Agy(_) => openremote_agy::config::default_model().map(|m| (m, None)),
            Backend::Plugin(plugin) => plugin.spec.default_model.clone().map(|model| (model, None)),
        }
    }
}

struct RegistryEntry {
    harness: Harness,
    backend: Option<Backend>,
}

pub struct HarnessRegistry {
    entries: Vec<RegistryEntry>,
    /// The overrides this registry was probed with - an install re-probes
    /// with the same ones.
    overrides: HashMap<String, PathBuf>,
    /// The Node.js pi would run on, by its own `--version` - whether pi's
    /// install needs a runtime set up first.
    node_version: Option<String>,
}
/// What each built-in driver actually reads. Fast is the version's fact;
/// the rest are the driver's own code paths, not a guess from the console.
/// Attachments are pictures sent with a message: claude takes base64 image
/// blocks in its stream-json user message, codex local image files as turn
/// input, pi base64 `images` on its rpc prompt, and OpenCode v2 inline files.
/// This describes the transport, not the selected model's capabilities.
fn honors(id: &str, version: Option<&str>) -> openremote_core::HarnessHonors {
    let fast = fast_supported(id, version);
    match id {
        "claude" => openremote_core::HarnessHonors {
            effort: true,
            fast,
            mcp: true,
            plugins: true,
            tools: true,
            attachments: true,
        },
        "codex" => openremote_core::HarnessHonors {
            effort: true,
            fast,
            mcp: true,
            plugins: false,
            tools: false,
            attachments: true,
        },
        "grok" => openremote_core::HarnessHonors {
            effort: true,
            fast,
            mcp: false,
            plugins: false,
            tools: false,
            attachments: false,
        },
        "pi" => openremote_core::HarnessHonors {
            effort: true,
            fast,
            mcp: false,
            plugins: false,
            tools: false,
            attachments: true,
        },
        "opencode" => openremote_core::HarnessHonors {
            attachments: version.is_some_and(|v| version_at_least(v, (2, 0, 0))),
            ..Default::default()
        },
        // Antigravity's effort rides in the model id.
        _ => openremote_core::HarnessHonors::default(),
    }
}

/// A plugin harness declares no honors object. Its models' own effort tiers
/// say whether an effort picker exists; its manifest's `fast` and `mcp` say
/// whether the driver reads those. Nothing else is claimed.
fn plugin_honors(spec: &HarnessSpec) -> openremote_core::HarnessHonors {
    let effort = spec.models.as_ref().is_some_and(|models| {
        models
            .iter()
            .any(|model| !model.reasoning_efforts.is_empty())
    });
    openremote_core::HarnessHonors {
        effort,
        fast: spec.traits.fast,
        mcp: spec.traits.mcp,
        ..Default::default()
    }
}

fn harness_from(id: &str, name: &str, resolution: &Resolution, version: Option<&str>) -> Harness {
    Harness {
        id: id.to_string(),
        name: name.to_string(),
        plugin: None,
        problem: None,
        path: match resolution {
            Resolution::Executable(p) => Some(p.display().to_string()),
            Resolution::NodeScript { node, script } => {
                Some(format!("{} {}", node.display(), script.display()))
            }
            Resolution::Unavailable => None,
        },
        version: version.map(String::from),
        available: resolution.is_available(),
        enabled: true,
        fast_supported: fast_supported(id, version),
        honors: honors(id, version),
        signed_in: None,
        app_accounts_supported: false,
        using_api_key: false,
        default_model: None,
        default_effort: None,
        custom_endpoint_supported: custom_endpoint_supported(id),
        permission_modes: permission_modes(id).to_vec(),
        default_permission: default_permission(id).map(String::from),
        // A built-in harness keeps its list in code, which is always the
        // build's own; nothing on this machine captured it.
        models_captured_at: None,
        settings_live: false,
    }
}

impl HarnessRegistry {
    /// No harnesses at all, and nothing probed: a device that drives the
    /// user's machines and runs nothing itself (the Android app).
    pub fn none() -> Self {
        Self {
            entries: Vec::new(),
            overrides: HashMap::new(),
            node_version: None,
        }
    }

    /// Probe every supported harness. `overrides` maps harness ids to
    /// binaries (e2e points them at fixture agents) and is authoritative
    /// where given. `plugins` are the harnesses installed plugins declare.
    /// One bounded probe per harness runs in parallel - a CLI that doesn't
    /// answer just stays unprobed, never a startup gate.
    pub async fn probe(overrides: &HashMap<String, PathBuf>, plugins: &[HarnessSpec]) -> Self {
        let claude =
            openremote_claude::resolve_claude(overrides.get("claude").map(|p| p.as_path()));
        let codex = openremote_codex::resolve_codex(overrides.get("codex").map(|p| p.as_path()));
        let grok = openremote_grok::resolve_grok(overrides.get("grok").map(|p| p.as_path()));
        let pi = openremote_pi::resolve_pi(overrides.get("pi").map(|p| p.as_path()));
        let opencode =
            openremote_opencode::resolve_opencode(overrides.get("opencode").map(|p| p.as_path()));
        let agy = openremote_agy::resolve_agy(overrides.get("agy").map(|p| p.as_path()));

        let node = crate::install::node_for_pi()
            .map(Resolution::Executable)
            .unwrap_or(Resolution::Unavailable);
        // These probes have no data dependencies. Running them in serial
        // batches made READY wait for each batch's slowest child in turn.
        let (
            v_claude,
            v_codex,
            v_grok,
            v_pi,
            v_opencode,
            v_agy,
            v_node,
            s_claude,
            s_codex,
            s_grok,
            s_opencode,
            codex_accounts,
            answers,
        ) = tokio::join!(
            probe_version(&claude),
            probe_version(&codex),
            probe_version(&grok),
            probe_version(&pi),
            probe_version(&opencode),
            probe_version(&agy),
            probe_version(&node),
            probe_signed_in(&claude, &["auth", "status"]),
            probe_signed_in(&codex, &["login", "status"]),
            probe_grok_signed_in(&grok),
            probe_signed_in(&opencode, &["providers", "list"]),
            probe_codex_device_login(&codex, overrides.contains_key("codex")),
            probe_plugin_drivers(plugins),
        );

        let mut entries = Vec::new();
        let mut push = |id: &str, name: &str, resolution: Resolution, version: Option<String>| {
            let backend = if resolution.is_available() {
                Some(match id {
                    "claude" => Backend::Claude(resolution.clone()),
                    "codex" => Backend::Codex(resolution.clone()),
                    "grok" => Backend::Grok(resolution.clone()),
                    "pi" => Backend::Pi(resolution.clone()),
                    "opencode" => Backend::Opencode(resolution.clone()),
                    _ => Backend::Agy(resolution.clone()),
                })
            } else {
                None
            };
            entries.push(RegistryEntry {
                harness: harness_from(id, name, &resolution, version.as_deref()),
                backend,
            });
        };
        push("claude", "Claude Code", claude, v_claude);
        push("codex", "Codex", codex, v_codex);
        push("grok", "Grok Build", grok, v_grok);
        push("pi", "Pi Agent", pi, v_pi);
        push("opencode", "OpenCode", opencode, v_opencode);
        push("agy", "Antigravity", agy, v_agy);
        for entry in &mut entries {
            entry.harness.app_accounts_supported =
                entry.harness.id == "codex" && entry.harness.available && codex_accounts;
            entry.harness.signed_in = match entry.harness.id.as_str() {
                "claude" => s_claude,
                "codex" => s_codex,
                "grok" => s_grok,
                "opencode" => s_opencode,
                // Pi's check needs a provider, and Antigravity has no status
                // command. Unknown, not a guessed sign-in.
                _ => None,
            };
            if entry.harness.id == "grok" {
                entry.harness.using_api_key = openremote_grok::auth::using_api_key();
            }
            // The pre-send model fact rides with the harness - the
            // harness's own config, its words (a fixture is not the
            // harness; its slots stay silent).
            if !overrides.contains_key(&entry.harness.id) {
                if let Some(backend) = entry.backend.as_ref() {
                    if let Some((model, effort)) = backend.default_model() {
                        entry.harness.default_model = Some(model);
                        entry.harness.default_effort = effort;
                    }
                }
            }
        }

        // Plugin harnesses: their drivers answer one bounded `--probe`
        // each, in parallel, and that answer is the row. A duplicate id
        // never shadows a built-in or an earlier plugin; the later one is
        // listed with the reason instead of silently disappearing.
        for (index, spec) in plugins.iter().enumerate() {
            let answer = answers.get(index).cloned().unwrap_or_default();
            let duplicate = entries.iter().any(|entry| entry.harness.id == spec.id);
            let mut problem = spec.problem.clone().or_else(|| answer.reason.clone());
            if duplicate {
                problem = Some(format!(
                    "another harness on this machine already uses the id '{}'",
                    spec.id
                ));
            } else if !answer.available && problem.is_none() {
                problem = Some("the plugin's harness driver is not usable".into());
            }
            let available = answer.available && !duplicate;
            entries.push(RegistryEntry {
                harness: Harness {
                    id: spec.id.clone(),
                    name: spec.name.clone(),
                    plugin: Some(spec.plugin.clone()),
                    problem,
                    path: available.then(|| spec.driver.display().to_string()),
                    version: answer.version,
                    available,
                    enabled: spec.enabled,
                    fast_supported: spec.traits.fast,
                    honors: plugin_honors(spec),
                    signed_in: answer.signed_in,
                    app_accounts_supported: false,
                    using_api_key: false,
                    default_model: spec.default_model.clone(),
                    default_effort: None,
                    custom_endpoint_supported: false,
                    permission_modes: spec.traits.permission_modes.clone(),
                    default_permission: spec.traits.default_permission.clone(),
                    // A plugin harness's list is measured: the driver's
                    // capture beats the manifest, and the stamp says when.
                    models_captured_at: spec.models_captured_at,
                    settings_live: spec.settings_live,
                },
                backend: available
                    .then(|| Backend::Plugin(Box::new(PluginBackend { spec: spec.clone() }))),
            });
        }

        Self {
            entries,
            overrides: overrides.clone(),
            node_version: v_node,
        }
    }

    /// Re-run the probe with the same overrides - after an install
    /// changed what's on this machine.
    pub async fn reprobe(&self, plugins: &[HarnessSpec]) -> Self {
        Self::probe(&self.overrides, plugins).await
    }

    /// The overrides this registry was probed with.
    pub fn overrides(&self) -> &HashMap<String, PathBuf> {
        &self.overrides
    }

    /// Lazy eviction: a spawn failed while the files
    /// this registry resolved are gone - the harness was uninstalled or
    /// moved under us since the probe. The entry keeps its slot and its
    /// facts but stops being offered (no backend) until a re-probe; an
    /// install or a sign-in already re-probes, so the harness comes back
    /// the moment it is really there again.
    pub fn mark_unavailable(&mut self, id: &str) {
        for entry in &mut self.entries {
            if entry.harness.id == id {
                entry.harness.available = false;
                entry.backend = None;
            }
        }
    }

    /// Whether a Node.js new enough for pi is on this machine.
    pub fn node_ready(&self) -> bool {
        self.node_version
            .as_deref()
            .is_some_and(|v| version_at_least(v, crate::install::PI_NODE_MIN))
    }

    pub fn harnesses(&self) -> Vec<Harness> {
        self.entries.iter().map(|e| e.harness.clone()).collect()
    }

    pub fn backend(&self, id: &str) -> Option<&Backend> {
        self.entries
            .iter()
            .find(|e| e.harness.id == id && e.harness.available)
            .and_then(|e| e.backend.as_ref())
    }

    /// Whether this harness slot is fixture-backed - the e2e suite
    /// injects binaries through the override map, and a fixture's login
    /// behavior is not a real sign-in. Production probed with no
    /// overrides; nothing there is a fixture.
    pub fn is_fixture(&self, id: &str) -> bool {
        self.overrides.contains_key(id)
    }
}

/// Debug/testing escape hatch: `OPENREMOTE_<HARNESS>_PATH` forces a
/// harness's binary (e.g. a fixture agent) without touching PATH. The
/// override is authoritative - an injected daemon never leaks to the
/// machine's real CLIs.
pub fn env_overrides() -> HashMap<String, PathBuf> {
    let mut map = HashMap::new();
    for (key, value) in std::env::vars_os() {
        let Some(key) = key.to_str() else { continue };
        let Some(rest) = key.strip_prefix("OPENREMOTE_") else {
            continue;
        };
        let Some(harness) = rest.strip_suffix("_PATH") else {
            continue;
        };
        if !harness.is_empty() {
            map.insert(harness.to_ascii_lowercase(), PathBuf::from(value));
        }
    }
    map
}

/// Whether the harness's own fast mode is usable at the probed version:
/// claude's headless `fastMode` needs v2.1.205+, codex's `fast` service
/// tier v0.110.0+. The other harnesses have no fast mode to offer - their
/// chips never render.
fn fast_supported(id: &str, version: Option<&str>) -> bool {
    match (id, version) {
        ("claude", Some(v)) => version_at_least(v, (2, 1, 205)),
        ("codex", Some(v)) => version_at_least(v, (0, 110, 0)),
        _ => false,
    }
}

/// Custom endpoints ship behind verified per-chat bindings. Claude's child
/// environment carries the endpoint directly; Codex and Grok stay hidden
/// until their harness-native override paths pass the fixture spike.
fn custom_endpoint_supported(id: &str) -> bool {
    matches!(id, "claude")
}

/// The permission words each harness's own CLI takes, in its spelling -
/// terminology parity: claude `--permission-mode default …`, codex
/// `approvalPolicy untrusted …` (the app-server's thread words), grok
/// `--permission-mode` (the six its own docs name), and agy `--mode` (the
/// three its CLI documents). Pi and opencode have no enumerable words -
/// empty, so the console renders no picker for them. (Opencode's driver does
/// pass a chat's word, which is OpenCode's own permission config, a JSON
/// object rather than a word from a list.) Each
/// word carries a human label the console shows instead of the raw CLI flag.
static CLAUDE_PERMISSION_MODES: std::sync::LazyLock<[PermissionWord; 4]> =
    std::sync::LazyLock::new(|| {
        [
            PermissionWord::new("default", "Ask for approval"),
            PermissionWord::new("acceptEdits", "Apply edits"),
            PermissionWord::new("bypassPermissions", "Skip approvals"),
            PermissionWord::new("plan", "Plan only"),
        ]
    });

static CODEX_PERMISSION_MODES: std::sync::LazyLock<[PermissionWord; 4]> =
    std::sync::LazyLock::new(|| {
        [
            PermissionWord::new("untrusted", "Ask first"),
            PermissionWord::new("on-failure", "Ask when it fails"),
            PermissionWord::new("on-request", "Ask as needed"),
            PermissionWord::new("never", "Never ask"),
        ]
    });

static GROK_PERMISSION_MODES: std::sync::LazyLock<[PermissionWord; 6]> =
    std::sync::LazyLock::new(|| {
        [
            PermissionWord::new("default", "Ask for approval"),
            PermissionWord::new("acceptEdits", "Apply edits"),
            PermissionWord::new("auto", "Auto-approve"),
            PermissionWord::new("dontAsk", "Never ask"),
            PermissionWord::new("bypassPermissions", "Skip approvals"),
            PermissionWord::new("plan", "Plan only"),
        ]
    });

static AGY_PERMISSION_MODES: std::sync::LazyLock<[PermissionWord; 3]> =
    std::sync::LazyLock::new(|| {
        [
            PermissionWord::new("accept-edits", "Accept edits"),
            PermissionWord::new("auto", "Auto-approve"),
            PermissionWord::new("plan", "Plan only"),
        ]
    });

/// The word the harness runs when nothing is picked - its own default,
/// not ours: claude and grok run `default`, codex's app-server thread
/// starts `on-request`. `None` where the harness has no words at all.
fn default_permission(id: &str) -> Option<&'static str> {
    match id {
        "claude" => Some("default"),
        "codex" => Some("on-request"),
        "grok" => Some("default"),
        _ => None,
    }
}

/// The first `d.d.d` run in a CLI's `--version` output, whatever else it
/// prints (`2.1.287 (Claude Code)`, `codex-cli 0.160.0`, …).
fn parse_version(text: &str) -> Option<String> {
    for token in text.split(|c: char| !(c.is_ascii_digit() || c == '.')) {
        let parts: Vec<&str> = token.split('.').collect();
        if parts.len() >= 3
            && parts
                .iter()
                .take(3)
                .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
        {
            return Some(token.to_string());
        }
    }
    None
}

/// Lexicographic `d.d.d` compare, shorter versions padded with zeros.
fn version_at_least(version: &str, min: (u64, u64, u64)) -> bool {
    let parts: Vec<u64> = version
        .split('.')
        .map(|p| p.parse::<u64>().unwrap_or(0))
        .collect();
    let at = |i: usize| parts.get(i).copied().unwrap_or(0);
    (at(0), at(1), at(2)) >= min
}

/// One bounded `--probe` per plugin harness driver, in parallel. A task that
/// panicked leaves the default answer, and the caller reads that as "no
/// answer" rather than as a usable harness.
async fn probe_plugin_drivers(plugins: &[HarnessSpec]) -> Vec<plugin_driver::ProbeAnswer> {
    let mut set = tokio::task::JoinSet::new();
    for (index, spec) in plugins.iter().enumerate() {
        let spec = spec.clone();
        set.spawn(async move { (index, plugin_driver::probe(&spec).await) });
    }
    let mut answers = vec![plugin_driver::ProbeAnswer::default(); plugins.len()];
    while let Some(joined) = set.join_next().await {
        if let Ok((index, answer)) = joined {
            if let Some(slot) = answers.get_mut(index) {
                *slot = answer;
            }
        }
    }
    answers
}

/// One bounded `--version` run against the resolved CLI - a catalog fact,
/// never a startup gate.
async fn probe_version(resolution: &Resolution) -> Option<String> {
    let (program, argv): (PathBuf, Vec<std::ffi::OsString>) = match resolution {
        Resolution::Executable(path) => (path.clone(), Vec::new()),
        Resolution::NodeScript { node, script } => {
            (node.clone(), vec![script.as_os_str().to_os_string()])
        }
        Resolution::Unavailable => return None,
    };
    let mut command = tokio::process::Command::new(&program);
    command
        .args(&argv)
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null());
    // Windows: no console flash, no Ctrl-C from a shared console; the
    // why lives on openremote_harness::creation_flags.
    #[cfg(windows)]
    command.creation_flags(openremote_harness::creation_flags());
    let probe = command.output();
    let output = tokio::time::timeout(std::time::Duration::from_secs(5), probe)
        .await
        .ok()?
        .ok()?;
    parse_version(&String::from_utf8_lossy(&output.stdout))
}

/// Grok has no status command. A browser login writes `~/.grok/auth.json`.
/// An xAI API key (`XAI_API_KEY`, or a model's `env_key`) is the other way
/// in, and it is enough on its own. A fixture binary is not Grok, so it
/// stays unknown.
async fn probe_grok_signed_in(resolution: &Resolution) -> Option<bool> {
    let version = probe_version(resolution).await?;
    if !version.starts_with("1.") {
        return None;
    }
    openremote_grok::auth::signed_in()
}

/// Whether the CLI reports itself signed in, in its own words.
///
/// - Claude: `auth status` JSON `loggedIn`.
/// - Codex: `login status` prints "Logged in" or "Not logged in".
/// - OpenCode: `providers list` ends with "N credentials".
///
/// `None` when the command cannot be asked (fixture binaries, a CLI that
/// did not answer). A fixture must not be reported as signed out.
async fn probe_signed_in(resolution: &Resolution, args: &[&str]) -> Option<bool> {
    parse_signed_in(&probe_words(resolution, args).await?)
}

async fn probe_codex_device_login(resolution: &Resolution, fixture: bool) -> bool {
    !fixture
        && probe_words(resolution, &["login", "--help"])
            .await
            .is_some_and(|help| help.split_whitespace().any(|word| word == "--device-auth"))
}

async fn probe_words(resolution: &Resolution, args: &[&str]) -> Option<String> {
    let (program, mut argv): (PathBuf, Vec<std::ffi::OsString>) = match resolution {
        Resolution::Executable(path) => (path.clone(), Vec::new()),
        Resolution::NodeScript { node, script } => {
            (node.clone(), vec![script.as_os_str().to_os_string()])
        }
        Resolution::Unavailable => return None,
    };
    argv.extend(args.iter().map(|arg| (*arg).into()));
    let mut command = tokio::process::Command::new(&program);
    command
        .args(&argv)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    // Windows: no console flash, no Ctrl-C from a shared console; the
    // why lives on openremote_harness::creation_flags.
    #[cfg(windows)]
    command.creation_flags(openremote_harness::creation_flags());
    let probe = command.output();
    let output = tokio::time::timeout(std::time::Duration::from_secs(8), probe)
        .await
        .ok()?
        .ok()?;
    Some(format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    ))
}

/// The harness's own status words. Anything else - a fixture's usage
/// text, a command the binary does not have - is unknown, not signed out.
fn permission_modes(id: &str) -> &'static [PermissionWord] {
    match id {
        "claude" => &*CLAUDE_PERMISSION_MODES,
        "codex" => &*CODEX_PERMISSION_MODES,
        "grok" => &*GROK_PERMISSION_MODES,
        "agy" => &*AGY_PERMISSION_MODES,
        _ => &[],
    }
}

fn parse_signed_in(text: &str) -> Option<bool> {
    let lower = text.to_ascii_lowercase();
    if let Some(value) = serde_json::from_str::<serde_json::Value>(text.trim())
        .ok()
        .and_then(|v| v.get("loggedIn").and_then(|b| b.as_bool()))
    {
        return Some(value);
    }
    if lower.contains("not logged in") {
        return Some(false);
    }
    if lower.contains("logged in") {
        return Some(true);
    }
    // OpenCode: "8 credentials" / "0 credentials". The box-drawing list
    // is not the fact; the count line is.
    if let Some(rest) = lower.split("credentials").next() {
        if lower.contains("credentials") {
            let count = rest
                .split(|c: char| !c.is_ascii_digit())
                .rfind(|p| !p.is_empty())
                .and_then(|p| p.parse::<u64>().ok());
            if let Some(count) = count {
                return Some(count > 0);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_come_out_of_whatever_the_cli_prints() {
        assert_eq!(
            parse_version("2.1.287 (Claude Code)"),
            Some("2.1.287".to_string())
        );
        assert_eq!(
            parse_version("codex-cli 0.160.0"),
            Some("0.160.0".to_string())
        );
        assert_eq!(
            parse_version("opencode v0.14.105\n"),
            Some("0.14.105".to_string())
        );
        assert_eq!(parse_version("no digits here"), None);
        assert_eq!(parse_version("1.2"), None);
        // a pre-release suffix never corrupts the number
        assert_eq!(parse_version("2.1.205-beta.1"), Some("2.1.205".to_string()));
    }

    #[test]
    fn sign_in_uses_the_harnesss_own_words() {
        assert_eq!(parse_signed_in(r#"{"loggedIn": true}"#), Some(true));
        assert_eq!(parse_signed_in(r#"{"loggedIn": false}"#), Some(false));
        assert_eq!(parse_signed_in("Logged in using ChatGPT"), Some(true));
        assert_eq!(parse_signed_in("Not logged in\n"), Some(false));
        assert_eq!(parse_signed_in("└  8 credentials\n"), Some(true));
        assert_eq!(parse_signed_in("0 credentials"), Some(false));
        // A fixture's usage text is not a sign-in fact.
        assert_eq!(parse_signed_in("fixture-agent 9.9.9\nUsage: fixture"), None);
    }

    #[test]
    fn fast_mode_gates_on_each_harnesss_own_minimum() {
        // claude: headless fastMode needs 2.1.205+
        assert!(fast_supported("claude", Some("2.1.205")));
        assert!(fast_supported("claude", Some("2.1.287")));
        assert!(!fast_supported("claude", Some("2.1.204")));
        assert!(!fast_supported("claude", None));
        // codex: the fast service tier needs 0.110.0+
        assert!(fast_supported("codex", Some("0.110.0")));
        assert!(fast_supported("codex", Some("0.160.0")));
        assert!(!fast_supported("codex", Some("0.109.9")));
        // nobody else offers a fast mode
        assert!(!fast_supported("grok", Some("9.9.9")));
        assert!(!fast_supported("pi", Some("9.9.9")));
        assert!(!fast_supported("opencode", Some("9.9.9")));
        assert!(!fast_supported("agy", Some("9.9.9")));
    }

    #[test]
    fn permission_words_come_from_each_harnesss_own_vocab() {
        // claude's own --permission-mode words, with human labels
        assert_eq!(
            permission_modes("claude"),
            &[
                PermissionWord::new("default", "Ask for approval"),
                PermissionWord::new("acceptEdits", "Apply edits"),
                PermissionWord::new("bypassPermissions", "Skip approvals"),
                PermissionWord::new("plan", "Plan only"),
            ]
        );
        assert_eq!(default_permission("claude"), Some("default"));
        // codex's own approvalPolicy words - the app-server's thread
        // vocabulary, `on-request` its default
        assert_eq!(
            permission_modes("codex"),
            &[
                PermissionWord::new("untrusted", "Ask first"),
                PermissionWord::new("on-failure", "Ask when it fails"),
                PermissionWord::new("on-request", "Ask as needed"),
                PermissionWord::new("never", "Never ask"),
            ]
        );
        assert_eq!(default_permission("codex"), Some("on-request"));
        // grok's own --permission-mode words, as its docs spell them
        assert_eq!(
            permission_modes("grok"),
            &[
                PermissionWord::new("default", "Ask for approval"),
                PermissionWord::new("acceptEdits", "Apply edits"),
                PermissionWord::new("auto", "Auto-approve"),
                PermissionWord::new("dontAsk", "Never ask"),
                PermissionWord::new("bypassPermissions", "Skip approvals"),
                PermissionWord::new("plan", "Plan only"),
            ]
        );
        assert_eq!(default_permission("grok"), Some("default"));
        // Antigravity's own --mode words. Its driver already passes them;
        // the registry is the only thing that was missing.
        assert_eq!(
            permission_modes("agy"),
            &[
                PermissionWord::new("accept-edits", "Accept edits"),
                PermissionWord::new("auto", "Auto-approve"),
                PermissionWord::new("plan", "Plan only"),
            ]
        );
        // No default: the CLI's own behavior is not ours to guess.
        assert_eq!(default_permission("agy"), None);
        // Neither has a list of words to offer: no words, no
        // default, no picker in the console.
        for id in ["pi", "opencode"] {
            assert_eq!(permission_modes(id).len(), 0, "{id} has no words");
            assert_eq!(default_permission(id), None);
        }
        // every default must be one of its own words - a default outside
        // the vocabulary would be a picker that can't render it
        for id in ["claude", "codex", "grok"] {
            let default = default_permission(id).expect("words but no default");
            assert!(
                permission_modes(id).iter().any(|w| w.word == default),
                "{id}'s default {default} is not one of its words"
            );
        }
    }

    #[test]
    fn each_harness_advertises_what_its_driver_honors() {
        let honors = |id: &str, version: Option<&str>| {
            harness_from(id, id, &Resolution::Unavailable, version).honors
        };
        let claude = honors("claude", Some("2.1.287"));
        assert!(
            claude.effort && claude.mcp && claude.plugins && claude.tools && claude.fast,
            "claude honors effort, fast, mcp, plugins and tools: {claude:?}"
        );
        assert!(claude.attachments, "claude reads pictures: {claude:?}");
        let codex = honors("codex", Some("0.160.0"));
        assert!(codex.effort && codex.mcp && codex.fast && codex.attachments);
        assert!(!codex.plugins && !codex.tools);
        let grok = honors("grok", None);
        assert!(grok.effort);
        assert!(!grok.fast && !grok.mcp && !grok.plugins && !grok.tools && !grok.attachments);
        let pi = honors("pi", None);
        assert!(pi.effort && !pi.mcp && !pi.plugins && !pi.tools);
        assert!(
            pi.attachments,
            "pi reads pictures on its rpc prompt: {pi:?}"
        );
        for id in ["opencode", "agy"] {
            let row = honors(id, None);
            assert!(
                !row.effort
                    && !row.fast
                    && !row.mcp
                    && !row.plugins
                    && !row.tools
                    && !row.attachments,
                "{id} does not honor a control its driver ignores: {row:?}"
            );
        }
        assert!(honors("opencode", Some("2.0.0")).attachments);
        assert!(!honors("opencode", Some("1.16.0")).attachments);
        // Fast is the version's fact on the two harnesses that have it.
        assert!(!honors("claude", Some("2.1.204")).fast);
        assert!(!honors("codex", Some("0.109.9")).fast);
    }

    #[test]
    fn a_plugin_harness_advertises_only_the_effort_its_manifest_models_name() {
        let mut spec = HarnessSpec {
            id: "toy".into(),
            name: "Toy".into(),
            plugin: "toy@local".into(),
            dir: std::path::PathBuf::new(),
            driver: std::path::PathBuf::new(),
            args: Vec::new(),
            models: Some(vec![ModelDescriptor {
                model: "toy-1".into(),
                display_name: None,
                resolved_model: None,
                reasoning_efforts: vec!["high".into()],
                is_default: true,
                detail: None,
                note: None,
            }]),
            default_model: Some("toy-1".into()),
            models_captured_at: None,
            settings_live: false,
            traits: crate::plugins::HarnessTraits::default(),
            enabled: true,
            problem: None,
        };
        let row = plugin_honors(&spec);
        assert!(row.effort, "a manifest with effort tiers honors the pick");
        assert!(!row.fast && !row.mcp && !row.plugins && !row.tools && !row.attachments);
        // No catalog means no effort picker, so the row must not claim one.
        spec.models = None;
        assert!(!plugin_honors(&spec).effort);
        // A manifest that says `fast` and `mcp` honors exactly those two.
        spec.traits.fast = true;
        spec.traits.mcp = true;
        let row = plugin_honors(&spec);
        assert!(row.fast && row.mcp);
        assert!(!row.effort && !row.plugins && !row.tools && !row.attachments);
    }
}
