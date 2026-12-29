import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildActivity, formatTokens } from "../src/activity.ts";
import { decode, encode } from "../src/discord-ipc.ts";
import { sessionTokens } from "../src/tokens.ts";

test("quadros IPC: ida e volta, inclusive quadro incompleto", () => {
  const one = encode(1, { a: "ç" });
  const { frames, rest } = decode(Buffer.concat([one, one.subarray(0, 5)]));
  assert.deepEqual(frames, [{ op: 1, data: { a: "ç" } }]);
  assert.equal(rest.length, 5);
});

test("tokens: conta cada message.id uma vez e inclui subagentes", () => {
  const dir = mkdtempSync(join(tmpdir(), "rp-"));
  const line = (id: string, out: number) =>
    JSON.stringify({ message: { id, usage: { input_tokens: 1, output_tokens: out, cache_read_input_tokens: 10 } } });
  writeFileSync(join(dir, "s.jsonl"), [line("a", 2), line("a", 5), line("b", 1), '{"incompl'].join("\n"));
  mkdirSync(join(dir, "s", "subagents"), { recursive: true });
  writeFileSync(join(dir, "s", "subagents", "agent-1.jsonl"), line("c", 3));
  assert.equal(sessionTokens(join(dir, "s.jsonl")), 16 + 12 + 14);
  rmSync(dir, { recursive: true });
});

test("texto do status omite o que não existe", () => {
  const activity = buildActivity(
    { sessionId: "x", transcriptPath: "", updatedAt: 0, model: "Sonnet 5.6", context: 34.4, version: "2.1.358" },
    1_200_000,
  );
  assert.equal(activity.details, "Sonnet 5.6 · 1.2M tokens");
  assert.equal(activity.state, "34%");
  assert.equal(activity.assets.small_text, "Claude Code v2.1.358");
  assert.equal(formatTokens(950), "950");
});
