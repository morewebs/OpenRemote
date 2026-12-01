//! Small route allowlist for an explicitly paired browser. The browser owns
//! no account or owner API credential; the internal credential stays here.
use std::sync::Arc;

use axum::{
    body::{Body, to_bytes},
    http::{Request, header},
};
use openremote_core::{ReceiptStatus, SessionId, model::Session, now_ms};
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

use super::GuestHost;

const RESPONSE_BYTES: usize = 20 * 1024;

pub(super) fn answer(status: u16, body: Value) -> Value {
    json!({ "status": status, "body": body })
}

fn refuse(status: u16, message: &str) -> Value {
    answer(status, json!({ "error": message }))
}

fn session_view(session: &Session, room: &str) -> Value {
    json!({
        "id": session.id,
        "executor": room,
        "harness": session.harness,
        "status": session.status,
        "title": session.title.as_deref().map(|s| super::label(s, 140)),
        "workspace": session.workspace,
        "model": session.model,
        "effort": session.effort,
        "fast": session.fast,
        "updated_at": session.updated_at,
        "created_at": session.created_at,
        "harness_session_ref": session.harness_session_ref.as_ref().map(|_| "resumable"),
    })
}

fn bounded(items: impl IntoIterator<Item = Value>) -> Vec<Value> {
    let mut size = 0;
    items
        .into_iter()
        .take_while(|item| {
            size += item.to_string().len() + 1;
            size < RESPONSE_BYTES - 256
        })
        .collect()
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
}

impl GuestHost {
    fn create_status(&self, id: &str, room: &str) -> Value {
        if let Some(receipt) = self.app.supervisor.receipt(id) {
            return match receipt.status {
                ReceiptStatus::Completed => receipt
                    .result
                    .and_then(|body| serde_json::from_value::<Session>(body).ok())
                    .map_or_else(
                        || refuse(502, "Could not read the created chat."),
                        |session| answer(200, session_view(&session, room)),
                    ),
                ReceiptStatus::Failed => refuse(409, "The App could not start this chat."),
                ReceiptStatus::Accepted => answer(202, json!({"delivery": "starting"})),
            };
        }
        if self
            .creating
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains(id)
        {
            return answer(202, json!({"delivery": "starting"}));
        }
        refuse(
            409,
            "The computer did not confirm creation. Check the chat list before trying again.",
        )
    }

    pub(super) async fn workspace(
        &self,
        phone: Uuid,
        room: &str,
        method: &str,
        path: &str,
        body: Value,
        issued_at: i64,
    ) -> Value {
        let (route, query) = path.split_once('?').unwrap_or((path, ""));
        let segments = route.split('/').skip(1).collect::<Vec<_>>();
        let allowed_chat = |value| SessionId::parse(value).and_then(|id| self.local_chat(id));
        if !route.starts_with('/') || path.len() > 512 {
            return refuse(403, "This action is not available over QR pairing.");
        }
        let (path, payload) = match (method, segments.as_slice()) {
            ("GET", ["paired", "create", id]) if valid_id(id) => {
                return self.create_status(&format!("qr:{phone}:{id}"), room);
            }
            ("GET", ["sessions"]) => {
                let mut rows = self.app.supervisor.sessions();
                rows.retain(|session| self.is_local(session));
                rows.sort_by_key(|session| std::cmp::Reverse(session.updated_at));
                return answer(
                    200,
                    json!(bounded(rows.iter().map(|s| session_view(s, room)))),
                );
            }
            ("GET", ["capabilities"]) => {
                let apps = self.app.supervisor.harnesses().into_iter().map(|mut app| {
                    app.path = None;
                    app.problem = None;
                    app.permission_modes.clear();
                    app.app_accounts_supported = false;
                    app.custom_endpoint_supported = false;
                    app.honors.attachments = false;
                    serde_json::to_value(app).unwrap_or(Value::Null)
                });
                return answer(
                    200,
                    json!({ "harnesses": bounded(apps), "daemon": env!("CARGO_PKG_VERSION") }),
                );
            }
            ("GET", ["projects"]) => {
                let projects = self
                    .app
                    .supervisor
                    .projects()
                    .into_iter()
                    .filter_map(|p| serde_json::to_value(p).ok());
                return answer(200, json!(bounded(projects)));
            }
            ("GET", ["model-endpoints" | "commands" | "files"]) => return answer(200, json!([])),
            ("GET", ["harnesses", app, "models"])
                if !app.is_empty()
                    && app
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b)) =>
            {
                (route.to_owned(), Value::Null)
            }
            ("GET", ["sync", "sessions", id, "events"]) => {
                let Some(session) = allowed_chat(id) else {
                    return refuse(404, "This chat is not on the paired computer.");
                };
                let from = query
                    .strip_prefix("from=")
                    .and_then(|value| value.parse::<u64>().ok())
                    .unwrap_or(0);
                let stored = self.app.store.lock().unwrap_or_else(|e| e.into_inner());
                let Ok((lines, head)) =
                    stored.raw_range(&session.id, from.saturating_add(1), 12 * 1024)
                else {
                    return refuse(404, "This chat is no longer available.");
                };
                let events = lines.into_iter().filter_map(|line| {
                    let mut event: Value = serde_json::from_str(&line).ok()?;
                    if event.get("session").is_some() {
                        event["session"] = session_view(&session, room);
                    }
                    if event["type"] == "decision.requested" {
                        event = json!({"seq": event["seq"], "type": "note.added", "text": "Check the computer for an approval or question."});
                    }
                    if event.to_string().len() > 6 * 1024 {
                        if let Some(text) = event["message"]["text"].as_str() {
                            let short: String = text.chars().take(1200).collect();
                            event["message"]["text"] = json!(format!("{short}…"));
                        }
                        if event.to_string().len() > 6 * 1024 {
                            event = json!({"seq": event["seq"], "type": "note.added", "text": "A large entry is available on the computer."});
                        }
                    }
                    if let Some(message) = event["message"].as_object_mut() { message.remove("images"); }
                    if let Some(event) = event.as_object_mut() { event.remove("images"); }
                    Some(event)
                });
                return answer(200, json!({ "events": bounded(events), "head": head }));
            }
            ("POST", ["sessions"]) => {
                let mut safe = json!({
                    "request_id": body["request_id"], "harness": body["harness"],
                    "model": body["model"], "effort": body["effort"],
                    "fast": body["fast"].as_bool().unwrap_or(false),
                });
                if let Some(path) = body["workspace"].as_str().filter(|s| !s.is_empty()) {
                    let chosen = std::path::Path::new(path);
                    if !self
                        .app
                        .supervisor
                        .projects()
                        .iter()
                        .any(|project| project.folders.iter().any(|folder| folder == chosen))
                    {
                        return refuse(
                            403,
                            "Choose a project that is already on the paired computer.",
                        );
                    }
                    safe["workspace"] = json!(path);
                }
                (route.to_owned(), safe)
            }
            (
                "POST",
                [
                    "sessions",
                    id,
                    action @ ("prompts" | "queue" | "stop" | "resume" | "interrupt" | "title"),
                ],
            ) => {
                let Some(session) = allowed_chat(id) else {
                    return refuse(404, "This chat is not on the paired computer.");
                };
                let mut safe = json!({ "request_id": body["request_id"] });
                if matches!(*action, "prompts" | "queue") {
                    let Some(text) = body["text"]
                        .as_str()
                        .map(str::trim)
                        .filter(|text| !text.is_empty() && !text.starts_with('/'))
                    else {
                        return refuse(
                            400,
                            "Send text without a slash command from this connection.",
                        );
                    };
                    if body
                        .get("attachments")
                        .and_then(Value::as_array)
                        .is_some_and(|items| !items.is_empty())
                    {
                        return refuse(413, "Send the attachment from OpenRemote on the computer.");
                    }
                    safe["text"] = json!(text);
                } else if *action == "title" {
                    safe["title"] = body["title"].clone();
                }
                (format!("/sessions/{}/{action}", session.id), safe)
            }
            _ => return refuse(403, "This action is not available over QR pairing."),
        };

        let mut payload = payload;
        if method == "POST" {
            let Some(id) = payload["request_id"].as_str().filter(|s| valid_id(s)) else {
                return refuse(400, "Missing request identifier.");
            };
            if !(-5_000..=30_000).contains(&now_ms().saturating_sub(issued_at)) {
                return refuse(409, "The connection changed. Try again.");
            }
            payload["request_id"] = json!(format!("qr:{phone}:{id}"));
        }
        let internal = Request::builder()
            .method(method)
            .uri(&path)
            .header(header::AUTHORIZATION, format!("Bearer {}", self.app.token))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(payload.to_string()));
        let Ok(internal) = internal else {
            return refuse(400, "Invalid request.");
        };
        if path == "/sessions" {
            let id = payload["request_id"]
                .as_str()
                .unwrap_or_default()
                .to_owned();
            if self.app.supervisor.receipt(&id).is_some() {
                return self.create_status(&id, room);
            }
            {
                let mut creating = self.creating.lock().unwrap_or_else(|e| e.into_inner());
                if creating.contains(&id) {
                    return answer(202, json!({"delivery": "starting"}));
                }
                if creating.len() >= 4 {
                    return refuse(429, "Several chats are starting. Try again in a moment.");
                }
                creating.insert(id.clone());
            }
            let creating = Arc::clone(&self.creating);
            let app = Arc::clone(&self.app);
            // Cold App startup can outlive a relay exchange. Keep the socket
            // responsive and have the same browser request id check its receipt.
            tokio::spawn(async move {
                let _ = crate::http::router(app).oneshot(internal).await;
                creating
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .remove(&id);
            });
            return answer(202, json!({"delivery": "starting"}));
        }
        let response = crate::http::router(Arc::clone(&self.app))
            .oneshot(internal)
            .await;
        let Ok(response) = response;
        let status = response.status();
        let Ok(bytes) = to_bytes(response.into_body(), RESPONSE_BYTES).await else {
            return refuse(413, "This response is too large for the paired connection.");
        };
        let body = serde_json::from_slice::<Value>(&bytes).unwrap_or(Value::Null);
        answer(status.as_u16(), body)
    }
}
