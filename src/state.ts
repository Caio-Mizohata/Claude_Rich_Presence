import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer, type Server } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Session } from "./models/session.ts";

export const DATA_DIR = join(homedir(), ".claude", "rich-presence");
const SESSIONS_DIR = join(DATA_DIR, "sessions");
// Trava de instância única: named pipe no Windows, socket Unix nos demais.
export const LOCK_PIPE =
  process.platform === "win32" ? "\\\\.\\pipe\\claude-rich-presence" : join(DATA_DIR, "daemon.sock");

const file = (id: string) => join(SESSIONS_DIR, `${id.replace(/[^\w-]/g, "")}.json`);

export function readSession(id: string): Session | undefined {
  try {
    return JSON.parse(readFileSync(file(id), "utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Grava a sessão de forma atômica: escreve em arquivo temporário e renomeia,
 * para o daemon nunca ler um JSON pela metade.
 */
export function writeSession(session: Session): void {
  mkdirSync(SESSIONS_DIR, { recursive: true });
  const tmp = `${file(session.sessionId)}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(session));
  renameSync(tmp, file(session.sessionId));
}

export const removeSession = (id: string) => rmSync(file(id), { force: true });

/**
 * Lê todas as sessões gravadas. Arquivos corrompidos são ignorados.
 */
export function listSessions(): Session[] {
  try {
    return readdirSync(SESSIONS_DIR)
      .filter((name) => name.endsWith(".json"))
      .flatMap((name) => readSession(name.slice(0, -5)) ?? []);
  } catch {
    return [];
  }
}

/** Diz se há alguém ouvindo no pipe. */
function isListening(path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = connect(path, () => {
      probe.end();
      resolve(true);
    });
    probe.on("error", () => resolve(false));
  });
}

function listen(path: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => socket.on("error", () => {}).end());
    server.once("error", reject);
    server.listen(path, () => resolve(server));
  });
}

/**
 * Ocupa o pipe de instância única. Retorna undefined se outro processo já o ocupa.
 * Um socket Unix continua no disco se o processo é morto; nesse caso ele é removido.
 */
export async function acquireLock(path: string = LOCK_PIPE): Promise<Server | undefined> {
  if (process.platform !== "win32") mkdirSync(dirname(path), { recursive: true });
  try {
    return await listen(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    if (process.platform === "win32" || (await isListening(path))) return undefined;
    rmSync(path, { force: true });
    return listen(path);
  }
}

/** Inicia o daemon se ninguém estiver ouvindo no pipe de instância única. */
export async function ensureDaemon(): Promise<void> {
  if (await isListening(LOCK_PIPE)) return;
  spawn(process.execPath, [fileURLToPath(new URL("./daemon.ts", import.meta.url))], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  }).unref();
}

export async function readStdin(): Promise<any> {
  let text = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) text += chunk;
  return JSON.parse(text);
}
