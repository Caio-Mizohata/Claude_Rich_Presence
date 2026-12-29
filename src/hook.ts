// SessionStart/SessionEnd. Não imprime nada: a saída iria para o contexto do Claude.
import type { HookInput } from "./models/hook.ts";
import { ensureDaemon, readSession, readStdin, removeSession, writeSession } from "./state.ts";

const input: HookInput = await readStdin();

if (input.hook_event_name === "SessionEnd") {
  removeSession(input.session_id);
} else {
  writeSession({
    startedAt: Date.now(),
    ...readSession(input.session_id),
    sessionId: input.session_id,
    transcriptPath: input.transcript_path,
    updatedAt: Date.now(),
  });
  await ensureDaemon();
}
