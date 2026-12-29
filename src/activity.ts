import type { Images } from "./models/images.ts";
import type { Session } from "./models/session.ts";

// Formata o total de tokens. 
export function formatTokens(n: number): string {
  if (n >= 999_950) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1e3).toFixed(1)}k`;
  return String(n);
}

// Formata os limites de uso.
export function formatLimits(s: Session): string {
  const parts = [
    ["Contexto", s.context],
    ["5h", s.fiveHour],
    ["7d", s.sevenDay],
  ] as const;
  return parts.flatMap(([label, v]) => (v === undefined ? [] : `${label} ${Math.round(v)}%`)).join(" · ");
}


/**
 * Monta o payload de atividade do Discord (details, state, assets e timestamps)
 * a partir da sessão e do total de tokens.
 */
export function buildActivity(s: Session, tokens: number, images: Images = {}) {
  return {
    assets: {
      large_image: images.largeImage,
      large_text: s.model,
      small_image: images.smallImage,
      small_text: s.version ? `Claude Code v${s.version}` : undefined,
    },
    details: `${s.model ?? "Claude Code"} · ${formatTokens(tokens)} tokens`,
    // No Discord o contexto vai só com a porcentagem; a statusline mantém o rótulo.
    state: formatLimits(s).replace("Contexto ", "") || undefined,
    timestamps: s.startedAt ? { start: s.startedAt } : undefined,
  };
}
