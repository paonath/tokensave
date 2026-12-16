//! Named values for the `OpenCode` search guardrail plugin and tool approvals.

/// Directory, beside the global `opencode.json` or under the project's
/// `.opencode/`, that `OpenCode` scans for single-file `.ts` plugins (V1 and
/// V2 both read the plural name).
pub(super) const PLUGIN_DIR: &str = "plugins";

/// Project directory that holds `OpenCode`'s project-scoped plugins.
pub(super) const LOCAL_CONFIG_DIR: &str = ".opencode";

/// Managed guardrail plugin file name.
pub(super) const PLUGIN_FILE: &str = "tokensave.ts";

/// First line of every managed plugin, used to refuse overwriting or deleting
/// a file tokensave did not write.
pub(super) const PLUGIN_MARKER: &str = "// tokensave-managed plugin";

/// Placeholder in the plugin templates for the JSON-quoted binary path.
pub(super) const PLUGIN_BIN_PLACEHOLDER: &str = "\"__TOKENSAVE_BIN__\"";

/// V1 plugin source: a `"tool.execute.before"` handler. V1 plugin code does
/// not run on V2, so each major gets its own template.
pub(super) const PLUGIN_SOURCE_V1: &str = include_str!("plugin_v1.ts");

/// V2 plugin source: `ctx.tool.hook("execute.before", ...)` inside `setup`.
pub(super) const PLUGIN_SOURCE_V2: &str = include_str!("plugin_v2.ts");

/// `OpenCode` names an MCP tool `{server}_{tool}`, so this server's tools are
/// `tokensave_<tool name>` in permission rules.
pub(super) const PERMISSION_PREFIX: &str = "tokensave_";

/// V1 config key: an object of `{ "<tool>": "allow" | "ask" | "deny" }`.
pub(super) const V1_PERMISSION_KEY: &str = "permission";

/// V2 config key: an ordered array of `{ action, resource, effect }` rules.
pub(super) const V2_PERMISSIONS_KEY: &str = "permissions";

/// V2 rule field naming the tool.
pub(super) const V2_ACTION_FIELD: &str = "action";

/// V2 rule field naming the resource; MCP tools use [`V2_ANY_RESOURCE`].
pub(super) const V2_RESOURCE_FIELD: &str = "resource";

/// V2 rule field holding the decision.
pub(super) const V2_EFFECT_FIELD: &str = "effect";

/// Resource of an MCP tool permission rule.
pub(super) const V2_ANY_RESOURCE: &str = "*";

/// Decision value that approves a tool, in both majors.
pub(super) const PERMISSION_ALLOW: &str = "allow";

/// Upper bound on the hook event read from stdin. A tool-call envelope is a
/// few kilobytes; anything larger is not the plugin's and passes.
pub(super) const HOOK_STDIN_LIMIT_BYTES: u64 = 1024 * 1024;

/// Envelope key holding the tool name, shared with the Kilo relay contract.
pub(super) const HOOK_TOOL_KEY: &str = "tool";

/// `OpenCode` V2 name of the native shell tool.
pub(super) const V2_SHELL_TOOL: &str = "shell";

/// Tool name the shared Kilo/OpenCode V1 evaluator reads for shell calls.
pub(super) const V1_BASH_TOOL: &str = "bash";

/// Exit status with which the hook asks the plugin to block the call.
pub(super) const HOOK_BLOCK_EXIT_CODE: i32 = 2;
