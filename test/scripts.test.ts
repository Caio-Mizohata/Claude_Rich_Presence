// Executa os scripts como o Claude Code faz: processo próprio, JSON no stdin.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Session } from "../src/models/session.ts";

const home = mkdtempSync(join(tmpdir(), "rp-home-"));
const dataDir = join(home, ".claude", "rich-presence");
// state.ts calcula LOCK_PIPE ao ser importado: a home falsa precisa vir antes.
process.env.USERPROFILE = process.env.HOME = home;
const { LOCK_PIPE } = await import("../src/state.ts");
const sessionFile = join(dataDir, "sessions", "s1.json");
const saved = (): Session => JSON.parse(readFileSync(sessionFile, "utf8"));

// Com o pipe ocupado, os scripts não iniciam um daemon de verdade.
const lock = createServer((socket) => socket.on("error", () => {}).end());

before(async () => {
  mkdirSync(dataDir, { recursive: true });
  await new Promise<void>((resolve, reject) => {
    lock.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") resolve(); // o daemon do usuário já ocupa o pipe
      else reject(error);
    });
    lock.listen(LOCK_PIPE, resolve);
  });
});
// Não apaga dataDir inteiro: no macOS o socket da trava mora nele.
beforeEach(() => {
  for (const name of ["sessions", "daemon.log"]) rmSync(join(dataDir, name), { recursive: true, force: true });
});
after(() => {
  lock.close();
  rmSync(home, { recursive: true, force: true });
});

function run(script: string, input: unknown = {}): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(new URL(`../src/${script}`, import.meta.url))], {
      env: { ...process.env, USERPROFILE: home, HOME: home },
      timeout: 10_000,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.on("error", () => {}); // o daemon não lê stdin
    child.stdin.end(JSON.stringify(input));
  });
}

const hookInput = (hook_event_name: string) => ({ hook_event_name, session_id: "s1", transcript_path: "t.jsonl" });

test("hook SessionStart grava a sessão e não imprime nada", async () => {
  const start = Date.now();
  assert.deepEqual(await run("hook.ts", hookInput("SessionStart")), { code: 0, stdout: "", stderr: "" });
  const session = saved();
  assert.equal(session.sessionId, "s1");
  assert.equal(session.transcriptPath, "t.jsonl");
  assert.ok(session.startedAt! >= start && session.startedAt! <= Date.now());
  assert.ok(session.updatedAt >= start);
});

test("hook SessionStart em sessão existente preserva início e modelo", async () => {
  mkdirSync(join(dataDir, "sessions"), { recursive: true });
  const old = { sessionId: "s1", transcriptPath: "antigo.jsonl", updatedAt: 1, startedAt: 1000, model: "Opus" };
  writeFileSync(sessionFile, JSON.stringify(old));
  await run("hook.ts", hookInput("SessionStart"));
  const session = saved();
  assert.equal(session.startedAt, 1000);
  assert.equal(session.model, "Opus");
  assert.equal(session.transcriptPath, "t.jsonl");
  assert.ok(session.updatedAt > 1);
});

test("hook SessionEnd remove a sessão", async () => {
  await run("hook.ts", hookInput("SessionStart"));
  assert.ok(existsSync(sessionFile));
  assert.deepEqual(await run("hook.ts", hookInput("SessionEnd")), { code: 0, stdout: "", stderr: "" });
  assert.equal(existsSync(sessionFile), false);
});

test("statusline imprime modelo e limites e grava a sessão", async () => {
  const start = Date.now();
  const { code, stdout } = await run("statusline.ts", {
    session_id: "s1",
    transcript_path: "t.jsonl",
    version: "2.1.0",
    model: { display_name: "Opus" },
    cost: { total_duration_ms: 60_000 },
    context_window: { used_percentage: 41.6 },
    rate_limits: { five_hour: { used_percentage: 10 }, seven_day: { used_percentage: 20 } },
  });
  assert.equal(code, 0);
  assert.equal(stdout, "Opus · Contexto 42% · 5h 10% · 7d 20%\n");

  const { startedAt, updatedAt, ...rest } = saved();
  assert.deepEqual(rest, {
    sessionId: "s1",
    transcriptPath: "t.jsonl",
    model: "Opus",
    version: "2.1.0",
    context: 41.6,
    fiveHour: 10,
    sevenDay: 20,
  });
  assert.ok(updatedAt >= start);
  assert.equal(startedAt! % 5000, 0);
  assert.ok(Math.abs(updatedAt - 60_000 - startedAt!) <= 2500);
});

test("statusline aceita campos ausentes ou nulos", async () => {
  const { code, stdout } = await run("statusline.ts", {
    session_id: "s1",
    transcript_path: "t.jsonl",
    model: { display_name: "Opus" },
    context_window: { used_percentage: null },
  });
  assert.equal(code, 0);
  assert.equal(stdout, "Opus\n");
  assert.equal("context" in saved(), false);
});

test("segundo daemon encerra sem fazer nada", async () => {
  assert.equal((await run("daemon.ts")).code, 0);
  assert.equal(existsSync(join(dataDir, "daemon.log")), false);
});

test("statusline sem modelo não grava \"undefined\"", async () => {
  const { code, stdout } = await run("statusline.ts", { session_id: "s1", transcript_path: "t.jsonl" });
  assert.equal(code, 0);
  assert.equal(stdout, "\n");
  assert.equal("model" in saved(), false);
});
