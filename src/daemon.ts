import { appendFileSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { buildActivity } from "./activity.ts";
import { connectDiscord } from "./discord-ipc.ts";
import type { Discord } from "./models/discord.ts";
import type { Session } from "./models/session.ts";
import { acquireLock, DATA_DIR, listSessions, removeSession } from "./state.ts";
import { sessionTokens } from "./tokens.ts";

const INTERVAL: number = 15_000;
const STALE: number = 60_000;

let lastLog: string = "";
function log(message: string) {
  if (message === lastLog) return;
  lastLog = message;
  mkdirSync(DATA_DIR, { recursive: true });
  appendFileSync(join(DATA_DIR, "daemon.log"), `${new Date().toISOString()} ${message}\n`);
}

// Instância única: se o pipe já está em uso, outro daemon está rodando.
const lock = await acquireLock();
if (!lock) process.exit(0);

const { clientId, ...images } = JSON.parse(readFileSync(new URL("../config.json", import.meta.url), "utf8"));
if (!clientId) {
  log("Preencha clientId em config.json");
  lock.close();
  process.exit(1);
}

// Última atividade real: o transcript muda quando há conversa; updatedAt só indica que está viva.
function activeAt(s: Session): number {
  try {
    return statSync(s.transcriptPath).mtimeMs;
  } catch {
    return 0;
  }
}

let discord: Discord | undefined;
let sent = "";

while (true) {
  const sessions = listSessions().filter((s) => {
    const alive = Date.now() - s.updatedAt < STALE;
    if (!alive) removeSession(s.sessionId);
    return alive;
  });
  if (sessions.length === 0) break;

  // Pega a sessão mais recente.
  const current = sessions.sort((a, b) => activeAt(b) - activeAt(a))[0]!;
  try {
    if (!discord || discord.closed) {
      discord = await connectDiscord(clientId, log);
      sent = "";
      log("conectado ao Discord");
    }
    const activity = buildActivity(current, sessionTokens(current.transcriptPath), images);
    const next = JSON.stringify(activity);
    if (next !== sent) {
      discord.setActivity(activity);
      sent = next;
    }
  } catch (error) {
    log((error as Error).message);
  }
  await sleep(INTERVAL);
}
lock.close(); // remove o socket no macOS
process.exit(0);
