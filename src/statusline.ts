import { formatLimits } from "./activity.ts";
import type { Session } from "./models/session.ts";
import { ensureDaemon, readStdin, writeSession } from "./state.ts";

const input = await readStdin();
const now = Date.now();
const duration: number | undefined = input.cost?.total_duration_ms;

const session: Session = {
  sessionId: input.session_id,
  transcriptPath: input.transcript_path,
  updatedAt: now,
  model: input.model?.display_name ?? undefined,
  version: input.version,
  // arredondado para o status não "mudar" a cada atualização
  startedAt: duration === undefined ? undefined : Math.round((now - duration) / 5000) * 5000,
  context: input.context_window?.used_percentage ?? undefined,
  fiveHour: input.rate_limits?.five_hour?.used_percentage ?? undefined,
  sevenDay: input.rate_limits?.seven_day?.used_percentage ?? undefined,
};

writeSession(session);
console.log([session.model, formatLimits(session)].filter(Boolean).join(" · "));
await ensureDaemon();
