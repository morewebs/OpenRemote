//! Bound what plugin schemas add to the MCP list without replacing tool
//! identities. The App still approves each original tool, not a gateway
//! that can run every plugin.

use std::hash::{DefaultHasher, Hash, Hasher};

use serde_json::{Value, json};

use super::{error_result, tool_result};

pub(crate) const INFO_TOOL: &str = "plugin_tool_info";
const RICH_BYTES: usize = 12 * 1024;
const DESCRIPTION_BYTES: usize = 64;
const DETAIL_BYTES: usize = 6 * 1024;

fn utf8_prefix(text: &str, bytes: usize) -> &str {
    let mut end = bytes.min(text.len());
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

fn info_definition() -> Value {
    json!({
        "name": INFO_TOOL,
        "description": "Read one installed plugin tool's argument schema. Does not run it. Call the named tool directly after inspection.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "description": "Full plugin__tool name from the tool list."},
                "cursor": {"type": "string", "description": "Continue metadata using a returned cursor."}
            },
            "required": ["name"]
        },
        "annotations": {"readOnlyHint": true}
    })
}

pub(super) fn listing(tools: Vec<Value>) -> Vec<Value> {
    let mut bytes = 2_usize; // Brackets around the tool array.
    let rich = tools.iter().all(|tool| {
        bytes = bytes.saturating_add(tool.to_string().len() + 1);
        bytes <= RICH_BYTES
    });
    if rich {
        return tools;
    }
    let mut compact = Vec::with_capacity(tools.len() + 1);
    for tool in tools {
        let description = tool["description"].as_str().unwrap_or("").trim();
        let short = utf8_prefix(description, DESCRIPTION_BYTES).trim_end();
        let summary = if short.len() < description.len() {
            format!("{short}... Get arguments with plugin_tool_info.")
        } else {
            format!("{short} Get arguments with plugin_tool_info.")
        };
        compact.push(json!({
            "name": tool["name"],
            "description": summary.trim(),
            "inputSchema": {"type": "object", "additionalProperties": true},
            "annotations": {"readOnlyHint": tool["annotations"]["readOnlyHint"]},
        }));
    }
    compact.push(info_definition());
    compact
}

/// An exact tool definition, with a continuation for legacy large schemas.
/// The cursor is tied to the definition, not state kept between calls.
pub(super) fn details(definition: &Value, cursor: Option<&str>) -> Value {
    let raw = definition.to_string();
    let mut hash = DefaultHasher::new();
    raw.hash(&mut hash);
    let revision = format!("{:016x}", hash.finish());
    let offset = match cursor {
        None => Some(0),
        Some(cursor) => cursor
            .split_once(':')
            .filter(|(key, _)| *key == revision)
            .and_then(|(_, pos)| pos.parse().ok()),
    };
    let Some((offset, rest)) = offset.and_then(|pos| raw.get(pos..).map(|rest| (pos, rest))) else {
        return error_result(
            "The plugin tool cursor is stale or invalid. Look up the tool without a cursor.",
        );
    };
    let page = utf8_prefix(rest, DETAIL_BYTES);
    if page.len() == rest.len() {
        return tool_result(json!(page));
    }
    let next = offset + page.len();
    json!({"content": [
        {"type": "text", "text": page},
        {"type": "text", "text": format!("Definition continues. Next cursor: {revision}:{next}")}
    ]})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn metadata_pages_are_bounded_lossless_and_tied_to_the_definition() {
        let tool = json!({"name": "notes__find", "description": "ab🍀".repeat(2_500)});
        let raw = tool.to_string();
        let mut cursor = None;
        let mut read = String::new();
        loop {
            let reply = details(&tool, cursor.as_deref());
            let chunk = reply["content"][0]["text"].as_str().unwrap();
            assert!(chunk.len() <= DETAIL_BYTES);
            read.push_str(chunk);
            let Some(next) = reply["content"][1]["text"].as_str() else {
                break;
            };
            let next = next.rsplit_once(' ').unwrap().1;
            assert_eq!(
                details(&json!({"name":"other__tool"}), Some(next))["isError"],
                true
            );
            cursor = Some(next.to_string());
        }
        assert_eq!(read, raw);
        assert_eq!(details(&tool, Some("invalid"))["isError"], true);
    }

    #[test]
    fn escaping_is_counted_and_small_catalogs_remain_unchanged() {
        let one = json!({
            "name": "notes__find", "description": "Notes",
            "inputSchema": {"type": "object", "description": "\\".repeat(3_100)},
            "annotations": {"readOnlyHint": true}
        });
        assert_eq!(listing(vec![one.clone()]), vec![one.clone()]);
        let many = listing(vec![one.clone(), one]);
        assert_eq!(many[2]["name"], INFO_TOOL);
        assert!(many[0]["inputSchema"].get("description").is_none());
        assert_eq!(many[0]["annotations"]["readOnlyHint"], true);
    }
}
