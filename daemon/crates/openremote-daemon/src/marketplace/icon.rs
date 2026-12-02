use std::fs;
use std::io::Read;
use std::path::Path;

use base64::{Engine, engine::general_purpose::STANDARD};

const MAX_ICON_BYTES: usize = 128 * 1024;
const MAX_CATALOG_ICON_BYTES: usize = 1024 * 1024;
const MAX_SIDE: u32 = 1024;
const PNG_HEADER: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR";

/// A catalog can only contribute small, local PNGs. Keeping a shared budget
/// prevents many individually valid images from bloating one catalog response.
pub(super) struct CatalogIcons {
    remaining: usize,
}

impl Default for CatalogIcons {
    fn default() -> Self {
        Self {
            remaining: MAX_CATALOG_ICON_BYTES,
        }
    }
}

impl CatalogIcons {
    pub(super) fn read(&mut self, root: &Path, value: &str) -> Option<String> {
        let relative = value.strip_prefix("./").unwrap_or(value);
        if !crate::plugins::relative_inside(relative)
            || !relative.ends_with(".png")
            || !relative.split('/').all(|part| {
                !part.is_empty() && !part.starts_with('.') && !part.ends_with(['.', ' '])
            })
        {
            return None;
        }
        let root = root.canonicalize().ok()?;
        let path = root.join(relative).canonicalize().ok()?;
        // Check the resolved path too, so a symlink cannot expose another
        // directory or reach a hidden path in the marketplace checkout.
        let inside = path.strip_prefix(&root).ok()?;
        if inside
            .components()
            .any(|part| part.as_os_str().to_string_lossy().starts_with('.'))
        {
            return None;
        }

        let limit = self.remaining.min(MAX_ICON_BYTES);
        let metadata = path.metadata().ok()?;
        if !metadata.is_file() || metadata.len() > limit as u64 {
            return None;
        }
        let mut bytes = Vec::new();
        fs::File::open(path)
            .ok()?
            .take(limit as u64 + 1)
            .read_to_end(&mut bytes)
            .ok()?;
        if bytes.len() > limit || !valid_header(&bytes) {
            return None;
        }
        self.remaining -= bytes.len();
        Some(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
    }
}

fn valid_header(bytes: &[u8]) -> bool {
    if !bytes.starts_with(PNG_HEADER) || bytes.len() < 33 {
        return false;
    }
    let width = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
    let height = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
    (1..=MAX_SIDE).contains(&width) && (1..=MAX_SIDE).contains(&height)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";

    #[test]
    fn images_resolve_from_the_cache_each_time_and_fit_the_budget() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("icon.png");
        let bytes = STANDARD.decode(PNG).unwrap();
        fs::write(&path, &bytes).unwrap();

        let mut icons = CatalogIcons {
            remaining: bytes.len(),
        };
        assert_eq!(
            icons.read(dir.path(), "./icon.png"),
            Some(format!("data:image/png;base64,{PNG}"))
        );
        assert!(icons.read(dir.path(), "icon.png").is_none());

        // Refresh may replace the same path; an already-built console gets
        // the new contents and keeps the fallback if the file goes away.
        let mut updated = bytes;
        updated.push(0);
        fs::write(&path, &updated).unwrap();
        assert_eq!(
            CatalogIcons::default().read(dir.path(), "icon.png"),
            Some(format!(
                "data:image/png;base64,{}",
                STANDARD.encode(updated)
            ))
        );
        fs::remove_file(path).unwrap();
        assert!(
            CatalogIcons::default()
                .read(dir.path(), "icon.png")
                .is_none()
        );
    }

    #[test]
    fn paths_and_images_outside_the_contract_are_ignored() {
        let dir = tempfile::tempdir().unwrap();
        let bytes = STANDARD.decode(PNG).unwrap();
        fs::create_dir(dir.path().join(".hidden")).unwrap();
        fs::write(dir.path().join(".hidden/icon.png"), &bytes).unwrap();
        fs::write(dir.path().join("wrong.png"), b"<svg/>").unwrap();
        fs::write(dir.path().join("large.png"), vec![0; MAX_ICON_BYTES + 1]).unwrap();
        let mut too_wide = bytes;
        too_wide[16..20].copy_from_slice(&(MAX_SIDE + 1).to_be_bytes());
        fs::write(dir.path().join("wide.png"), too_wide).unwrap();

        let mut icons = CatalogIcons::default();
        for path in [
            "https://example.com/icon.png",
            "C:/icon.png",
            "/icon.png",
            "../icon.png",
            "sub/../icon.png",
            "sub\\icon.png",
            ".hidden/icon.png",
            "wrong.png",
            "large.png",
            "wide.png",
            "missing.png",
            "icon.svg",
        ] {
            assert!(icons.read(dir.path(), path).is_none(), "{path}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_link_cannot_read_an_icon_outside_the_marketplace() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let target = outside.path().join("outside.png");
        fs::write(&target, STANDARD.decode(PNG).unwrap()).unwrap();
        std::os::unix::fs::symlink(&target, root.path().join("escaped.png")).unwrap();
        assert!(
            CatalogIcons::default()
                .read(root.path(), "escaped.png")
                .is_none()
        );
    }
}
