import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Session } from "./models/session.ts";

export const DATA_DIR = join(homedir(), ".claude", "rich-presence");
const SESSIONS_DIR = join(DATA_DIR, "sessions");
export const LOCK_PIPE = "\\\\.\\pipe\\claude-rich-presence";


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

/** Inicia o daemon se ninguém estiver ouvindo no pipe de instância única. */
export function ensureDaemon(): Promise<void> {
  return new Promise((resolve) => {
    const probe = connect(LOCK_PIPE, () => {
      probe.end();
      resolve();
    });
    probe.on("error", () => {
      spawn(process.execPath, [fileURLToPath(new URL("./daemon.ts", import.meta.url))], {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      }).unref();
      resolve();
    });
  });
}

export async function readStdin(): Promise<any> {
  let text = "";
  for await (const chunk of process.stdin.setEncoding("utf8")) text += chunk;
  return JSON.parse(text);
}
