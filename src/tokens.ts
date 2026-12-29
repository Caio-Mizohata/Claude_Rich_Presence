import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// Cache por arquivo para não reler transcripts que não mudaram.
const cache = new Map<string, { stamp: string; usage: Map<string, number> }>();

function readUsage(path: string): Map<string, number> {
  const { mtimeMs, size } = statSync(path);
  const stamp = `${mtimeMs}:${size}`;
  const hit = cache.get(path);
  if (hit?.stamp === stamp) return hit.usage;

  const usage = new Map<string, number>();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    try {
      const { message } = JSON.parse(line);
      const u = message.usage;
      // Uma resposta ocupa várias linhas: a última por message.id vence.
      usage.set(
        message.id,
        (u.input_tokens ?? 0) +
          (u.output_tokens ?? 0) +
          (u.cache_creation_input_tokens ?? 0) +
          (u.cache_read_input_tokens ?? 0),
      );
    } catch {} // linha vazia, incompleta ou sem usage
  }
  cache.set(path, { stamp, usage });
  return usage;
}

/**
 * Soma os tokens da sessão: transcript principal mais os de subagentes.
 * Cada message.id é contado uma vez, porque uma resposta aparece em várias linhas.
 */
export function sessionTokens(transcriptPath: string): number {
  const subagents = join(transcriptPath.replace(/\.jsonl$/, ""), "subagents");
  const paths = [transcriptPath];
  try {
    for (const name of readdirSync(subagents, { recursive: true, encoding: "utf8" })) {
      if (name.endsWith(".jsonl")) paths.push(join(subagents, name));
    }
  } catch {} // sessão sem subagentes

  const all = new Map<string, number>();
  for (const path of paths) {
    try {
      for (const [id, total] of readUsage(path)) all.set(id, total);
    } catch {} // transcript ainda não criado
  }
  return [...all.values()].reduce((a, b) => a + b, 0);
}
