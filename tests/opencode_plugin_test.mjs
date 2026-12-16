// Run with Node 22.6+: node --experimental-strip-types --test tests/opencode_plugin_test.mjs
// No OpenCode installation, model API, user configuration, or additional dependency.
// Covers both managed plugins: V1 (`"tool.execute.before"`) and V2
// (`ctx.tool.hook("execute.before")`). The relay cases render a plugin against a
// fake `tokensave` shell script, so they need a POSIX shell and are skipped on
// Windows; CI runs them on Linux.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const V1_SOURCE = new URL("../src/agents/integrations/opencode/plugin_v1.ts", import.meta.url);
const V2_SOURCE = new URL("../src/agents/integrations/opencode/plugin_v2.ts", import.meta.url);
const POSIX = process.platform !== "win32";
const PROJECT_DIR = "/work/project";
const HOOK_COMMAND = "hook-opencode-pre-tool-use";

// Fake binary behaviour, read from its environment.
const FAKE_DIR_VAR = "TOKENSAVE_TEST_FAKE_DIR";
const FAKE_EXIT_VAR = "TOKENSAVE_TEST_FAKE_EXIT";
const FAKE_REASON_VAR = "TOKENSAVE_TEST_FAKE_REASON";

let rendered = 0;

/** Writes a fake tokensave binary and returns its path and record dir. */
function fakeBinary({ exit = 0, reason = "" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tsopencode-"));
  const bin = join(dir, "tokensave");
  writeFileSync(
    bin,
    [
      "#!/bin/sh",
      `printf '%s\\n' "$*" > "$${FAKE_DIR_VAR}/args"`,
      `cat > "$${FAKE_DIR_VAR}/stdin"`,
      `[ -n "$${FAKE_REASON_VAR}" ] && printf '%s' "$${FAKE_REASON_VAR}" >&2`,
      `exit "$${FAKE_EXIT_VAR}"`,
      "",
    ].join("\n"),
  );
  chmodSync(bin, 0o755);
  process.env[FAKE_DIR_VAR] = dir;
  process.env[FAKE_EXIT_VAR] = String(exit);
  process.env[FAKE_REASON_VAR] = reason;
  return { bin, dir };
}

/** Renders a plugin template for `bin` and imports it. */
async function importRendered(sourceUrl, bin, dir) {
  const source = readFileSync(sourceUrl, "utf8").replace('"__TOKENSAVE_BIN__"', JSON.stringify(bin));
  rendered += 1;
  const file = join(dir, `plugin-${rendered}.ts`);
  writeFileSync(file, source);
  return import(pathToFileURL(file).href);
}

/** V1: returns a `(tool, args, sessionID)` caller of the before-hook. */
async function v1Hook(bin, dir) {
  const module = await importRendered(V1_SOURCE, bin, dir);
  const hooks = await module.TokensaveGuardrail({ directory: PROJECT_DIR });
  const before = hooks["tool.execute.before"];
  return (tool, args, sessionID) => before({ tool, sessionID }, { args });
}

/** V2: runs `setup` against a fake context and returns the same caller shape. */
async function v2Hook(bin, dir) {
  const module = await importRendered(V2_SOURCE, bin, dir);
  const plugin = module.default;
  assert.equal(typeof plugin.id, "string");
  let registered;
  await plugin.setup({
    location: { directory: PROJECT_DIR },
    tool: {
      hook: async (name, callback) => {
        assert.equal(name, "execute.before");
        registered = callback;
        return { dispose() {} };
      },
    },
  });
  return (tool, input, sessionID) => registered({ tool, input, sessionID });
}

const VARIANTS = [
  { name: "V1", load: v1Hook, shell: "bash" },
  { name: "V2", load: v2Hook, shell: "shell" },
];

for (const { name, load, shell } of VARIANTS) {
  test(`${name}: the plugin fails open when the binary cannot run`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "tsopencode-"));
    const call = await load(join(dir, "missing-tokensave"), dir);
    for (const tool of ["grep", "glob", shell]) {
      assert.equal(await call(tool, { pattern: "Sym" }, "s"), undefined);
    }
  });

  test(`${name}: unguarded tools are never relayed`, { skip: !POSIX }, async () => {
    const { bin, dir } = fakeBinary({ exit: 2, reason: "blocked" });
    const call = await load(bin, dir);
    for (const tool of ["read", "edit", "execute", "tokensave_tokensave_search"]) {
      assert.equal(await call(tool, { pattern: "Sym" }, "s"), undefined);
    }
    assert.equal(existsSync(join(dir, "stdin")), false, "the binary was not run");
  });

  test(`${name}: a guarded call is relayed and blocked on exit 2`, { skip: !POSIX }, async () => {
    const { bin, dir } = fakeBinary({ exit: 2, reason: "STOP: use tokensave_search" });
    const call = await load(bin, dir);
    const args = { command: "grep -rn my_function src" };
    await assert.rejects(call(shell, args, "ses_1"), { message: "STOP: use tokensave_search" });
    assert.equal(readFileSync(join(dir, "args"), "utf8").trim(), HOOK_COMMAND);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "stdin"), "utf8")), {
      tool: shell,
      args,
      cwd: PROJECT_DIR,
      session_id: "ses_1",
    });
  });

  test(`${name}: a block without a reason uses the default message`, { skip: !POSIX }, async () => {
    const { bin, dir } = fakeBinary({ exit: 2 });
    const call = await load(bin, dir);
    await assert.rejects(call("glob", { pattern: "*.rs" }), /tokensave MCP tools/);
  });

  test(`${name}: any other exit status lets the call through`, { skip: !POSIX }, async () => {
    for (const exit of [0, 1, 3]) {
      const { bin, dir } = fakeBinary({ exit, reason: "ignored" });
      const call = await load(bin, dir);
      assert.equal(await call("grep", { pattern: "Sym" }), undefined);
    }
  });

  test(`${name}: missing args are sent as an empty object`, { skip: !POSIX }, async () => {
    const { bin, dir } = fakeBinary();
    const call = await load(bin, dir);
    assert.equal(await call("grep", undefined), undefined);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "stdin"), "utf8")).args, {});
  });
}
