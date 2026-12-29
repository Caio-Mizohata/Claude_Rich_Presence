import assert from "node:assert/strict";
import { test } from "node:test";
import { buildActivity, formatLimits, formatTokens } from "../src/activity.ts";
import type { Session } from "../src/models/session.ts";

const base: Session = { sessionId: "x", transcriptPath: "", updatedAt: 0 };

test("formatTokens: limites entre unidades", () => {
  const cases: [number, string][] = [
    [0, "0"],
    [999, "999"],
    [1000, "1.0k"],
    [999_949, "999.9k"],
    [999_950, "1.0M"], // nunca "1000.0k"
    [12_345_678, "12.3M"],
  ];
  for (const [n, expected] of cases) assert.equal(formatTokens(n), expected);
});

test("formatLimits: ordem, arredondamento e 0% visível", () => {
  assert.equal(formatLimits({ ...base, context: 0, fiveHour: 12.5, sevenDay: 99.4 }), "Contexto 0% · 5h 13% · 7d 99%");
  assert.equal(formatLimits({ ...base, sevenDay: 7 }), "7d 7%");
  assert.equal(formatLimits(base), "");
});

test("buildActivity: sessão recém-iniciada só tem o texto padrão", () => {
  // O JSON é o que chega ao Discord: campos undefined precisam sumir.
  assert.deepEqual(JSON.parse(JSON.stringify(buildActivity(base, 0))), {
    assets: {},
    details: "Claude Code · 0 tokens",
  });
});

test("buildActivity: repassa imagens e início", () => {
  const activity = buildActivity({ ...base, startedAt: 5000, model: "Opus" }, 0, { largeImage: "grande", smallImage: "cc" });
  assert.equal(activity.assets.large_image, "grande");
  assert.equal(activity.assets.large_text, "Opus");
  assert.equal(activity.assets.small_image, "cc");
  assert.deepEqual(activity.timestamps, { start: 5000 });
});

test("buildActivity: contexto aparece sem o rótulo", () => {
  assert.equal(buildActivity({ ...base, context: 18, fiveHour: 47 }, 0).state, "18% · 5h 47%");
});
