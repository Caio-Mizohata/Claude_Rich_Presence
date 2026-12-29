import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";

// state.ts calcula DATA_DIR ao ser importado: a home falsa precisa vir antes.
const home = mkdtempSync(join(tmpdir(), "rp-home-"));
process.env.USERPROFILE = process.env.HOME = home;
const { acquireLock, DATA_DIR, listSessions, readSession, removeSession, writeSession } = await import("../src/state.ts");
assert.ok(DATA_DIR.startsWith(home), "o teste não pode tocar nas sessões reais");

const sessionsDir = join(DATA_DIR, "sessions");
const session = (sessionId: string) => ({ sessionId, transcriptPath: "t.jsonl", updatedAt: 1 });

beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));
after(() => rmSync(home, { recursive: true, force: true }));

test("sem pasta de sessões: lista vazia e leitura undefined", () => {
  assert.deepEqual(listSessions(), []);
  assert.equal(readSession("x"), undefined);
});

test("grava, sobrescreve e lê sem deixar arquivo temporário", () => {
  writeSession(session("a-1"));
  writeSession({ ...session("a-1"), model: "Opus" });
  assert.deepEqual(readSession("a-1"), { ...session("a-1"), model: "Opus" });
  assert.deepEqual(readdirSync(sessionsDir), ["a-1.json"]);
});

test("listSessions ignora JSON corrompido e arquivos .tmp", () => {
  writeSession(session("a"));
  writeSession(session("b"));
  writeFileSync(join(sessionsDir, "ruim.json"), '{"sessionId":');
  writeFileSync(join(sessionsDir, "c.json.1.tmp"), JSON.stringify(session("c")));
  assert.deepEqual(listSessions().map((s) => s.sessionId).sort(), ["a", "b"]);
});

test("removeSession apaga só a sessão pedida e tolera id inexistente", () => {
  writeSession(session("a"));
  writeSession(session("b"));
  removeSession("a");
  removeSession("nunca-existiu");
  assert.deepEqual(listSessions().map((s) => s.sessionId), ["b"]);
});

test("id com caminho não escapa da pasta de sessões", () => {
  writeSession(session("../../fora"));
  assert.deepEqual(readdirSync(sessionsDir), ["fora.json"]);
  assert.equal(existsSync(join(home, ".claude", "fora.json")), false);
});

test("trava: só um dono por vez", async () => {
  const path = process.platform === "win32" ? `\\\\.\\pipe\\rp-lock-${process.pid}` : join(home, "l.sock");
  const first = await acquireLock(path);
  assert.ok(first);
  assert.equal(await acquireLock(path), undefined);
  first.close();
});

test("trava: recupera socket deixado por processo morto", { skip: process.platform === "win32" }, async () => {
  const path = join(home, "morto.sock");
  const script = `require("node:net").createServer().listen(${JSON.stringify(path)}, () => process.kill(process.pid, "SIGKILL"))`;
  spawnSync(process.execPath, ["-e", script]);
  assert.ok(existsSync(path));
  const lock = await acquireLock(path);
  assert.ok(lock);
  lock.close();
});
