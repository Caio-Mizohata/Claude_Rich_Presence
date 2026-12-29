import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { sessionTokens } from "../src/tokens.ts";

function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "rp-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const line = (id: string, usage: object) => `${JSON.stringify({ message: { id, usage } })}\n`;

test("transcript inexistente soma zero", (t) => {
  assert.equal(sessionTokens(join(tempDir(t), "nada.jsonl")), 0);
});

test("soma os quatro tipos de token e ignora linhas sem usage", (t) => {
  const path = join(tempDir(t), "s.jsonl");
  writeFileSync(
    path,
    `${JSON.stringify({ type: "user", message: { role: "user", content: "oi" } })}\n` +
      `${JSON.stringify({ type: "summary" })}\n\n` +
      line("a", {
        input_tokens: 1,
        output_tokens: 20,
        cache_creation_input_tokens: 300,
        cache_read_input_tokens: 4000,
      }),
  );
  assert.equal(sessionTokens(path), 4321);
});

test("transcript que cresce é relido, apesar do cache", (t) => {
  const path = join(tempDir(t), "s.jsonl");
  writeFileSync(path, line("a", { output_tokens: 5 }));
  assert.equal(sessionTokens(path), 5);
  assert.equal(sessionTokens(path), 5);
  appendFileSync(path, line("b", { output_tokens: 7 }));
  assert.equal(sessionTokens(path), 12);
});

test("subagentes: lê subpastas, ignora outros arquivos e não repete ids do principal", (t) => {
  const dir = tempDir(t);
  const nested = join(dir, "s", "subagents", "sub");
  mkdirSync(nested, { recursive: true });
  writeFileSync(join(dir, "s.jsonl"), line("a", { output_tokens: 1 }));
  writeFileSync(join(nested, "agent.jsonl"), line("a", { output_tokens: 1 }) + line("b", { output_tokens: 10 }));
  writeFileSync(join(nested, "agent.meta.json"), line("c", { output_tokens: 100 }));
  assert.equal(sessionTokens(join(dir, "s.jsonl")), 11);
});
