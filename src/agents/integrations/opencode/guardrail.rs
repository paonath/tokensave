//! Managed `OpenCode` search guardrail plugin: render, install, uninstall and
//! doctor check. The plugin relays native search calls to
//! `tokensave hook-opencode-pre-tool-use` (see [`super::hook`]).

use std::path::{Path, PathBuf};

use crate::agents::DoctorCounters;
use crate::errors::Result;

use super::constants::{
    PLUGIN_BIN_PLACEHOLDER, PLUGIN_FILE, PLUGIN_MARKER, PLUGIN_SOURCE_V1, PLUGIN_SOURCE_V2,
};

/// Renders the managed plugin for the detected major and binary path.
pub(super) fn plugin_source(tokensave_bin: &str, v2: bool) -> String {
    let template = if v2 {
        PLUGIN_SOURCE_V2
    } else {
        PLUGIN_SOURCE_V1
    };
    let bin = serde_json::Value::String(tokensave_bin.to_string()).to_string();
    template.replace(PLUGIN_BIN_PLACEHOLDER, &bin)
}

/// Whether `contents` is a plugin tokensave wrote.
pub(super) fn is_managed(contents: &str) -> bool {
    contents.starts_with(PLUGIN_MARKER)
}

/// Writes the guardrail plugin into `plugin_dir`, or refreshes it when it is
/// ours. A file at that path that tokensave did not write is left alone: it
/// is the user's plugin, and replacing it would silently delete their
/// behaviour.
pub(super) fn install(plugin_dir: &Path, tokensave_bin: &str, v2: bool) -> Result<()> {
    let path = plugin_dir.join(PLUGIN_FILE);
    let body = plugin_source(tokensave_bin, v2);

    if let Ok(existing) = std::fs::read_to_string(&path) {
        if existing == body {
            return Ok(());
        }
        if !is_managed(&existing) {
            crate::agent_note!(
                "  {} exists and was not written by tokensave, leaving it unchanged",
                path.display()
            );
            return Ok(());
        }
    }

    std::fs::create_dir_all(plugin_dir)?;
    std::fs::write(&path, &body)?;
    crate::agent_note!(
        "\x1b[32m✔\x1b[0m Added search guardrail plugin to {}",
        path.display()
    );
    Ok(())
}

/// Removes the guardrail plugin, and its directory when tokensave's file was
/// the only one in it.
pub(super) fn uninstall(plugin_dir: &Path) {
    let path = plugin_dir.join(PLUGIN_FILE);
    let ours = std::fs::read_to_string(&path).is_ok_and(|c| is_managed(&c));
    if ours && std::fs::remove_file(&path).is_ok() {
        crate::agent_note!(
            "\x1b[32m✔\x1b[0m Removed guardrail plugin {}",
            path.display()
        );
        let is_empty = std::fs::read_dir(plugin_dir).is_ok_and(|mut e| e.next().is_none());
        if is_empty {
            std::fs::remove_dir(plugin_dir).ok();
        }
    }
}

/// Path of the managed plugin inside `plugin_dir`.
pub(super) fn plugin_path(plugin_dir: &Path) -> PathBuf {
    plugin_dir.join(PLUGIN_FILE)
}

/// Checks that the guardrail plugin is installed and current for the
/// detected major and the binary the registered MCP server runs.
pub(super) fn doctor_check(
    dc: &mut DoctorCounters,
    plugin_dir: &Path,
    registered_bin: Option<&str>,
    v2: bool,
) {
    let path = plugin_path(plugin_dir);
    let Ok(contents) = std::fs::read_to_string(&path) else {
        dc.warn(&format!(
            "{} not found — install the search guardrail with `tokensave install --agent opencode`",
            path.display()
        ));
        return;
    };
    if !is_managed(&contents) {
        dc.info(&format!(
            "{} was not written by tokensave: search guardrail not managed",
            path.display()
        ));
        return;
    }
    match registered_bin {
        None => dc.warn("cannot verify the guardrail plugin without a registered binary"),
        Some(bin) if contents == plugin_source(bin, v2) => {
            dc.pass(&format!("Search guardrail installed ({})", path.display()));
        }
        Some(_) => dc.fail(&format!(
            "Search guardrail at {} is stale or for another OpenCode major — reinstall it with \
             `tokensave install --agent opencode`",
            path.display()
        )),
    }
}
