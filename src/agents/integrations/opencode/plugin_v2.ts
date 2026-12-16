// tokensave-managed plugin: rewritten by `tokensave install --agent opencode`,
// removed by `tokensave uninstall --agent opencode`. Local edits are lost on
// the next install, so keep your own logic in a separate plugin file.
//
// OpenCode 2.x runs the `execute.before` tool hook before every tool call,
// and a hook that throws aborts the call. This plugin relays the native
// search tools to the hidden `tokensave hook-opencode-pre-tool-use`
// subcommand, which keeps the classification in Rust, and blocks the call
// when it exits with status 2. Any other outcome, including a missing or
// failing binary, lets the call through.
//
// The default export is the object `Plugin.define` from `@opencode/plugin`
// returns unchanged, so the plugin needs no package dependency.

import { spawn } from "node:child_process";

const TOKENSAVE_BIN = "__TOKENSAVE_BIN__";

/** Stable plugin id OpenCode 2 requires. */
const PLUGIN_ID = "tokensave.guardrail";

/** Hidden subcommand that classifies the call. */
const HOOK_COMMAND = "hook-opencode-pre-tool-use";

/** Native tools whose arguments the guardrail classifies; every other tool passes. */
const GUARDED_TOOLS = new Set(["shell", "glob", "grep"]);

/** Exit status with which the subcommand asks to block the call. */
const BLOCK_EXIT_CODE = 2;

/** Used when the subcommand blocks without printing a reason. */
const DEFAULT_BLOCK_REASON =
  "This search looks like a code-symbol lookup; use the tokensave MCP tools.";

interface TokensaveRun {
  /** Process exit code, or null when the process could not run at all. */
  code: number | null;
  stderr: string;
}

/** The `execute.before` event fields this plugin reads. */
interface ExecuteBefore {
  tool: string;
  sessionID?: string;
  input: unknown;
}

/** The parts of the OpenCode 2 plugin context this plugin uses. */
interface GuardrailContext {
  location?: { directory?: string };
  tool: {
    hook: (
      name: "execute.before",
      callback: (event: ExecuteBefore) => Promise<void>,
    ) => Promise<unknown>;
  };
}

/** Runs a hidden tokensave subcommand, failing open on any spawn problem. */
function runTokensave(args: string[], stdin: string): Promise<TokensaveRun> {
  return new Promise((resolve) => {
    let stderr = "";
    let settled = false;
    const finish = (code: number | null) => {
      if (!settled) {
        settled = true;
        resolve({ code, stderr });
      }
    };
    let child;
    try {
      child = spawn(TOKENSAVE_BIN, args, { stdio: ["pipe", "ignore", "pipe"] });
    } catch {
      finish(null);
      return;
    }
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", () => finish(null));
    child.on("close", (code: number | null) => finish(code));
    child.stdin?.on("error", () => finish(null));
    child.stdin?.end(stdin);
  });
}

export default {
  id: PLUGIN_ID,
  async setup(ctx: GuardrailContext) {
    const directory = ctx.location?.directory;
    await ctx.tool.hook("execute.before", async (event) => {
      if (!GUARDED_TOOLS.has(event.tool)) {
        return;
      }
      const request = JSON.stringify({
        tool: event.tool,
        args: event.input ?? {},
        cwd: directory ?? process.cwd(),
        session_id: event.sessionID,
      });
      const { code, stderr } = await runTokensave([HOOK_COMMAND], request);
      if (code === BLOCK_EXIT_CODE) {
        throw new Error(stderr.trim() || DEFAULT_BLOCK_REASON);
      }
    });
  },
};
