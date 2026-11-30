//! Read-only, account-free phone access. The outbound socket can carry
//! exactly two encrypted messages: redeem an invite or read the guest view.

use std::{
    path::PathBuf,
    sync::{Arc, Mutex, MutexGuard},
    time::Duration,
};

use axum::{
    Json, Router,
    extract::{Path, State},
    http::{StatusCode, Uri, header},
    middleware,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use futures_util::{SinkExt, StreamExt};
use openremote_cloud::{https::Http, sha256};
use openremote_core::{fsx::write_private, now_ms};
use ring::{
    aead::{AES_256_GCM, Aad, LessSafeKey, Nonce, UnboundKey},
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::{Notify, watch};
use tokio_tungstenite::{
    WebSocketStream, client_async_with_config,
    tungstenite::{Message, client::IntoClientRequest, protocol::WebSocketConfig},
};
use uuid::Uuid;

use crate::{
    app::App,
    pairing::{CODE_TTL_MS, clean_name, console_cors, owner_gate},
};

const MAX_GUESTS: usize = 32;
const CONNECT_DEADLINE: Duration = Duration::from_secs(6);
const MAX_FRAME: usize = 32 * 1024;
const PREFIX: &str = "openremote-guest-v1";
type Secret = [u8; 32];
type Socket = WebSocketStream<Box<dyn openremote_cloud::https::Io>>;

#[derive(Clone, Deserialize, Serialize)]
struct Guest {
    id: Uuid,
    name: String,
    paired_at: i64,
    secret: Secret,
}

#[derive(Clone, Deserialize, Serialize)]
struct Saved {
    host_secret: Secret,
    phones: Vec<Guest>,
}

struct Invite {
    secret: Secret,
    expires: tokio::time::Instant,
}

#[derive(Default)]
struct Inner {
    saved: Option<Saved>,
    invite: Option<Invite>,
    damaged: bool,
}

impl Inner {
    fn host_needed(&mut self) -> Option<Secret> {
        if self
            .invite
            .as_ref()
            .is_some_and(|invite| invite.expires <= tokio::time::Instant::now())
        {
            self.invite = None;
        }
        let saved = self.saved.as_ref()?;
        (self.invite.is_some() || !saved.phones.is_empty()).then_some(saved.host_secret)
    }
}

pub struct GuestHost {
    app: Arc<App>,
    path: PathBuf,
    base: Option<String>,
    inner: Mutex<Inner>,
    actions: tokio::sync::Mutex<()>,
    wake: Notify,
    online: watch::Sender<bool>,
}

impl GuestHost {
    pub fn start(app: Arc<App>) -> Arc<Self> {
        let configured = std::env::var("OPENREMOTE_GUEST_API").ok();
        Self::start_at(
            app,
            configured
                .as_deref()
                .unwrap_or(openremote_cloud::config::DEFAULT_API),
        )
    }

    fn start_at(app: Arc<App>, base: &str) -> Arc<Self> {
        let path = app.data_dir.join("guest-phones.json");
        let mut state = Inner::default();
        match std::fs::read(&path) {
            Ok(bytes) => {
                state.saved = serde_json::from_slice::<Saved>(&bytes)
                    .ok()
                    .filter(|saved| saved.phones.len() <= MAX_GUESTS);
                state.damaged = state.saved.is_none();
            }
            Err(error) => state.damaged = error.kind() != std::io::ErrorKind::NotFound,
        }
        let host = Arc::new(Self {
            app,
            path,
            base: api_base(base),
            inner: Mutex::new(state),
            actions: tokio::sync::Mutex::new(()),
            wake: Notify::new(),
            online: watch::channel(false).0,
        });
        tokio::spawn(Arc::clone(&host).run());
        host
    }

    fn inner(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|err| err.into_inner())
    }

    fn save(&self, saved: &Saved) -> std::io::Result<()> {
        write_private(&self.path, &serde_json::to_vec(saved)?)
    }

    pub fn control_router(self: &Arc<Self>) -> Router {
        Router::new()
            .route("/pairing/code", post(mint))
            .route("/pairing/cancel", post(cancel))
            .route("/pairing/phones", get(phones))
            .route("/pairing/phones/{id}/revoke", post(revoke))
            .layer(middleware::from_fn_with_state(
                Arc::clone(&self.app),
                owner_gate,
            ))
            .layer(console_cors())
            .with_state(Arc::clone(self))
    }

    fn view(&self, inner: &Inner) -> Value {
        let phones: Vec<_> = inner
            .saved
            .iter()
            .flat_map(|saved| &saved.phones)
            .map(
                |phone| json!({ "id": phone.id, "name": phone.name, "paired_at": phone.paired_at }),
            )
            .collect();
        json!({
            "phones": phones,
            "relay_online": *self.online.borrow(),
            "invite_active": inner.invite.as_ref().is_some_and(|invite| invite.expires > tokio::time::Instant::now()),
            "notice": inner.damaged.then_some("OpenRemote could not read its saved guest access. Existing guests are not connected."),
        })
    }

    async fn run(self: Arc<Self>) {
        let (Some(base), http) = (self.base.as_deref(), Http::new()) else {
            return;
        };
        let mut delay = Duration::from_millis(500);
        loop {
            let secret = self.inner().host_needed();
            let Some(secret) = secret else {
                delay = Duration::from_millis(500);
                self.wake.notified().await;
                continue;
            };
            if let Ok(Some(socket)) =
                tokio::time::timeout(CONNECT_DEADLINE, connect(&http, base, &secret)).await
            {
                delay = Duration::from_millis(500);
                self.online.send_replace(true);
                self.serve(socket).await;
                self.online.send_replace(false);
            }
            tokio::select! {
                _ = self.wake.notified() => {}
                _ = tokio::time::sleep(delay) => {}
            }
            delay = (delay * 2).min(Duration::from_secs(20));
        }
    }

    async fn serve(&self, mut socket: Socket) {
        let mut tick = tokio::time::interval(Duration::from_secs(1));
        let mut seen = tokio::time::Instant::now();
        loop {
            if self.inner().host_needed().is_none() {
                let _ = tokio::time::timeout(Duration::from_millis(500), socket.close(None)).await;
                return;
            }
            tokio::select! {
                _ = self.wake.notified() => {}
                _ = tick.tick() => { if seen.elapsed() > Duration::from_secs(55) { return } }
                msg = socket.next() => {
                    seen = tokio::time::Instant::now();
                    let reply = match msg {
                        Some(Ok(Message::Binary(raw))) if raw.len() <= 2048 => {
                            if self.inner().host_needed().is_none() { return }
                            Message::Binary(self.handle(&raw).unwrap_or_default().into())
                        },
                        // Reading the ping queues its pong in tungstenite.
                        Some(Ok(Message::Ping(_))) => {
                            if !matches!(tokio::time::timeout(Duration::from_secs(3), socket.flush()).await, Ok(Ok(()))) { return }
                            continue;
                        }
                        _ => return,
                    };
                    if !matches!(tokio::time::timeout(Duration::from_secs(3), socket.send(reply)).await, Ok(Ok(()))) {
                        return;
                    }
                }
            }
        }
    }

    fn handle(&self, raw: &[u8]) -> Option<Vec<u8>> {
        let packet: Packet = serde_json::from_slice(raw).ok()?;
        let mut inner = self.inner();
        let saved = inner.saved.as_ref()?;
        let invite = packet.key == "invite";
        let secret = if invite {
            let code = inner.invite.as_ref()?;
            if code.expires <= tokio::time::Instant::now() {
                return None;
            }
            code.secret
        } else {
            let id = Uuid::parse_str(&packet.key).ok()?;
            saved.phones.iter().find(|p| p.id == id)?.secret
        };
        let key = aead(&secret)?;
        let nonce = decode_array::<12>(&packet.nonce)?;
        let mut clear = URL_SAFE_NO_PAD.decode(&packet.ciphertext).ok()?;
        let clear = key
            .open_in_place(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(format!("{PREFIX}/request/{}", packet.key)),
                &mut clear,
            )
            .ok()?;
        let value = match (invite, serde_json::from_slice::<Operation>(clear).ok()?) {
            (false, Operation::Home) => self.projection(),
            (
                true,
                Operation::Pair {
                    phone,
                    secret,
                    name,
                },
            ) => {
                let secret = decode_array::<32>(&secret)?;
                if saved.phones.len() >= MAX_GUESTS {
                    json!({"error": "This computer has no free guest slots. Remove a phone and try again."})
                } else if saved.phones.iter().any(|p| p.id == phone) {
                    return None;
                } else {
                    let mut next = saved.clone();
                    next.phones.push(Guest {
                        id: phone,
                        secret,
                        name: clean_name(name.as_deref()),
                        paired_at: now_ms(),
                    });
                    if self.save(&next).is_err() {
                        json!({"error": "The computer could not save guest access. Try again."})
                    } else {
                        inner.saved = Some(next);
                        inner.invite = None;
                        self.projection()
                    }
                }
            }
            _ => return None,
        };
        let response_nonce = random::<12>()?;
        let mut ciphertext = serde_json::to_vec(&value).ok()?;
        key.seal_in_place_append_tag(
            Nonce::assume_unique_for_key(response_nonce),
            Aad::from(format!("{PREFIX}/response/{}", packet.nonce)),
            &mut ciphertext,
        )
        .ok()?;
        serde_json::to_vec(&json!({
            "nonce": URL_SAFE_NO_PAD.encode(response_nonce),
            "ciphertext": URL_SAFE_NO_PAD.encode(ciphertext),
        }))
        .ok()
    }

    fn projection(&self) -> Value {
        fn label(text: &str, limit: usize) -> String {
            text.chars()
                .filter(|c| !c.is_control())
                .take(limit)
                .collect()
        }
        let mut recent = self.app.supervisor.sessions();
        recent.sort_by_key(|chat| std::cmp::Reverse(chat.updated_at));
        let chats: Vec<_> = recent
            .iter()
            .take(25)
            .map(|chat| {
                json!({
                    "title": label(chat.title.as_deref().unwrap_or("New chat"), 140),
                    "harness": label(&chat.harness, 48),
                })
            })
            .collect();
        let harnesses: Vec<_> = self
            .app
            .supervisor
            .harnesses()
            .iter()
            .filter(|app| app.enabled)
            .take(32)
            .map(|app| label(&app.id, 48))
            .collect();
        json!({
            "computer": { "name": label(&openremote_core::hostname(), 128), "harnesses": harnesses },
            "chats": chats,
        })
    }
}

#[derive(Deserialize)]
struct Packet {
    key: String,
    nonce: String,
    ciphertext: String,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum Operation {
    Home,
    Pair {
        phone: Uuid,
        secret: String,
        name: Option<String>,
    },
}

fn random<const N: usize>() -> Option<[u8; N]> {
    let mut bytes = [0; N];
    SystemRandom::new().fill(&mut bytes).ok()?;
    Some(bytes)
}

fn decode_array<const N: usize>(value: &str) -> Option<[u8; N]> {
    URL_SAFE_NO_PAD.decode(value).ok()?.try_into().ok()
}

fn aead(secret: &Secret) -> Option<LessSafeKey> {
    Some(LessSafeKey::new(
        UnboundKey::new(&AES_256_GCM, secret).ok()?,
    ))
}

fn api_base(base: &str) -> Option<String> {
    let base = base.trim_end_matches('/');
    let uri: Uri = base.parse().ok()?;
    let authority = uri.authority()?;
    if authority.as_str().contains('@') || uri.query().is_some() || base.contains('#') {
        return None;
    }
    match uri.scheme_str()? {
        "https" => Some(base.to_string()),
        "http" if matches!(uri.host()?, "127.0.0.1" | "[::1]") => Some(base.to_string()),
        _ => None,
    }
}

fn room(secret: &Secret) -> String {
    URL_SAFE_NO_PAD.encode(&sha256(secret)[..16])
}

async fn connect(http: &Http, base: &str, secret: &Secret) -> Option<Socket> {
    let (scheme, rest) = base.split_once("://")?;
    let scheme = if scheme == "https" { "wss" } else { "ws" };
    let uri: Uri = format!("{scheme}://{rest}/g/{}/host", room(secret))
        .parse()
        .ok()?;
    let mut request = uri.to_string().into_client_request().ok()?;
    request.headers_mut().insert(
        header::AUTHORIZATION,
        format!("Bearer {}", URL_SAFE_NO_PAD.encode(secret))
            .parse()
            .ok()?,
    );
    let stream = http.connect(&uri).await.ok()?;
    let config = WebSocketConfig::default()
        .max_message_size(Some(MAX_FRAME))
        .max_frame_size(Some(MAX_FRAME));
    let (mut socket, _) = client_async_with_config(request, stream, Some(config))
        .await
        .ok()?;
    match socket.next().await? {
        Ok(Message::Text(hello)) if hello == "guest-v1" => Some(socket),
        _ => None,
    }
}

fn error(status: StatusCode, why: &'static str) -> Response {
    (status, Json(json!({ "error": why }))).into_response()
}

async fn mint(State(host): State<Arc<GuestHost>>) -> Response {
    let _action = host.actions.lock().await;
    let Some(base) = &host.base else {
        return error(
            StatusCode::SERVICE_UNAVAILABLE,
            "The moreweb relay address is not configured correctly.",
        );
    };
    let Some(secret) = random() else {
        return error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "OpenRemote could not make a secure guest invite.",
        );
    };
    let ttl = Duration::from_millis(CODE_TTL_MS as u64);
    let host_secret = {
        let mut inner = host.inner();
        if inner.damaged {
            return error(
                StatusCode::CONFLICT,
                "OpenRemote could not read its saved guest access.",
            );
        }
        if inner.saved.is_none() {
            let Some(host_secret) = random() else {
                return error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "OpenRemote could not make a secure guest link.",
                );
            };
            let saved = Saved {
                host_secret,
                phones: vec![],
            };
            if host.save(&saved).is_err() {
                return error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "OpenRemote could not save its guest settings.",
                );
            }
            inner.saved = Some(saved);
        }
        let saved = inner
            .saved
            .as_ref()
            .expect("guest settings just initialized");
        if saved.phones.len() >= MAX_GUESTS {
            return error(
                StatusCode::CONFLICT,
                "Remove a guest phone before adding another one.",
            );
        }
        let host_secret = saved.host_secret;
        inner.invite = Some(Invite {
            secret,
            expires: tokio::time::Instant::now() + ttl,
        });
        host_secret
    };
    let expires_at = now_ms() + CODE_TTL_MS;
    let mut online = host.online.subscribe();
    host.wake.notify_one();
    if !matches!(
        tokio::time::timeout(CONNECT_DEADLINE, online.wait_for(|online| *online)).await,
        Ok(Ok(_))
    ) {
        host.inner().invite = None;
        host.wake.notify_one();
        return error(
            StatusCode::SERVICE_UNAVAILABLE,
            "OpenRemote could not reach the moreweb relay. Check your internet connection, then try again.",
        );
    }
    let mut view = host.view(&host.inner());
    view["url"] = json!(format!(
        "{base}/g/{}#{}",
        room(&host_secret),
        URL_SAFE_NO_PAD.encode(secret)
    ));
    view["expires_at"] = json!(expires_at);
    ([(header::CACHE_CONTROL, "no-store")], Json(view)).into_response()
}

async fn cancel(State(host): State<Arc<GuestHost>>) -> Json<Value> {
    let _action = host.actions.lock().await;
    let mut inner = host.inner();
    inner.invite = None;
    host.wake.notify_one();
    Json(host.view(&inner))
}

async fn phones(State(host): State<Arc<GuestHost>>) -> Json<Value> {
    Json(host.view(&host.inner()))
}

async fn revoke(State(host): State<Arc<GuestHost>>, Path(id): Path<Uuid>) -> Response {
    let _action = host.actions.lock().await;
    let mut inner = host.inner();
    let Some(mut saved) = inner.saved.clone() else {
        return error(
            StatusCode::NOT_FOUND,
            "That guest phone is not connected to this computer.",
        );
    };
    let len = saved.phones.len();
    saved.phones.retain(|phone| phone.id != id);
    if len == saved.phones.len() {
        return error(
            StatusCode::NOT_FOUND,
            "That guest phone is not connected to this computer.",
        );
    }
    if host.save(&saved).is_err() {
        return error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "OpenRemote could not remove this guest phone. Try again.",
        );
    }
    inner.saved = Some(saved);
    host.wake.notify_one();
    Json(host.view(&inner)).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{app::AppOptions, registry::HarnessRegistry, supervisor::Supervisor};
    use openremote_core::Store;

    fn host(dir: &std::path::Path) -> Arc<GuestHost> {
        let store = Arc::new(Mutex::new(Store::open(dir.to_path_buf()).unwrap()));
        let app = App::assemble(
            AppOptions {
                token: "test owner credential".into(),
                data_dir: dir.to_path_buf(),
                cloud: openremote_cloud::CloudConfig::from_env(),
            },
            store.clone(),
            Supervisor::new(store, HarnessRegistry::none()),
        );
        GuestHost::start_at(app, "disabled")
    }

    fn packet(id: &str, key: &Secret, payload: Value) -> Vec<u8> {
        let nonce = random().unwrap();
        let mut ciphertext = serde_json::to_vec(&payload).unwrap();
        aead(key)
            .unwrap()
            .seal_in_place_append_tag(
                Nonce::assume_unique_for_key(nonce),
                Aad::from(format!("{PREFIX}/request/{id}")),
                &mut ciphertext,
            )
            .unwrap();
        serde_json::to_vec(&json!({
            "key": id, "nonce": URL_SAFE_NO_PAD.encode(nonce), "ciphertext": URL_SAFE_NO_PAD.encode(ciphertext),
        })).unwrap()
    }

    fn read(key: &Secret, request: &[u8], reply: &[u8]) -> Option<Value> {
        let request: Packet = serde_json::from_slice(request).unwrap();
        let reply: Value = serde_json::from_slice(reply).unwrap();
        let mut bytes = URL_SAFE_NO_PAD.decode(reply["ciphertext"].as_str()?).ok()?;
        let clear = aead(key)?
            .open_in_place(
                Nonce::assume_unique_for_key(decode_array(reply["nonce"].as_str()?)?),
                Aad::from(format!("{PREFIX}/response/{}", request.nonce)),
                &mut bytes,
            )
            .ok()?;
        serde_json::from_slice(clear).ok()
    }

    #[tokio::test]
    async fn invite_and_guest_keys_have_separate_exact_capabilities() {
        let dir = tempfile::tempdir().unwrap();
        let host = host(dir.path());
        let phone = Uuid::new_v4();
        let invite_key = [15; 32];
        let phone_key = [16; 32];
        let new_invite = |lifetime| Invite {
            secret: invite_key,
            expires: tokio::time::Instant::now() + lifetime,
        };
        let initial = Saved {
            host_secret: [2; 32],
            phones: vec![],
        };
        host.save(&initial).unwrap();
        host.inner().saved = Some(initial);
        let ask = json!({"op":"pair", "phone":phone, "secret":URL_SAFE_NO_PAD.encode(phone_key), "name":"Test phone"});
        let join = packet("invite", &invite_key, ask.clone());
        host.inner().invite = Some(new_invite(Duration::ZERO));
        assert!(
            host.handle(&join).is_none(),
            "expired invites cannot be used"
        );
        host.inner().invite = Some(new_invite(Duration::from_secs(60)));
        assert!(
            host.handle(&packet("invite", &[6; 32], ask)).is_none(),
            "wrong key"
        );
        assert!(
            host.handle(&packet("invite", &invite_key, json!({"op":"home"})))
                .is_none()
        );
        let reply = host.handle(&join).unwrap();
        let projection = read(&invite_key, &join, &reply).unwrap();
        assert_eq!(projection["chats"], json!([]));
        assert!(projection["computer"]["name"].is_string());
        assert!(host.handle(&join).is_none(), "the invite is spent");
        let id = phone.to_string();
        let check = packet(&id, &phone_key, json!({"op":"home"}));
        let next = packet(&id, &phone_key, json!({"op":"home"}));
        let reload = self::host(dir.path());
        let reply = reload.handle(&check).unwrap();
        assert_eq!(read(&phone_key, &check, &reply), Some(projection));
        assert!(
            read(&phone_key, &next, &reply).is_none(),
            "a stale response cannot satisfy a new request"
        );
        assert!(
            reload
                .handle(&packet(&id, &invite_key, json!({"op":"home"})))
                .is_none()
        );
        assert!(
            reload
                .handle(&packet(&id, &phone_key, json!({"op":"run"})))
                .is_none()
        );
        assert_eq!(
            revoke(State(reload.clone()), Path(phone)).await.status(),
            200
        );
        assert!(
            reload.handle(&check).is_none(),
            "revocation takes effect immediately"
        );
        let fresh = self::host(dir.path());
        assert!(
            fresh.handle(&check).is_none(),
            "revocation survives restart"
        );
        assert!(
            fresh.inner().host_needed().is_none(),
            "no guest means no relay link"
        );
    }

    #[test]
    fn guest_transport_requires_https_except_for_loopback_fixtures() {
        assert!(api_base("https://api.moreweb.space/v1/openremote").is_some());
        assert!(api_base("http://127.0.0.1:5175/v1/openremote").is_some());
        assert!(api_base("http://192.168.0.5/v1/openremote").is_none());
        assert!(api_base("https://api.moreweb.space/v1/openremote?test=1").is_none());
        assert!(api_base("https://test@api.moreweb.space").is_none());
    }
}
