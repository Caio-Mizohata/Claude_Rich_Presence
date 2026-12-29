/** Estado de uma sessão do Claude Code, gravado em ~/.claude/rich-presence/sessions. */
export type Session = {
  sessionId: string;
  transcriptPath: string;
  updatedAt: number;
  model?: string;
  version?: string;
  startedAt?: number;
  context?: number;
  fiveHour?: number;
  sevenDay?: number;
};
