/** Entrada que o Claude Code envia aos hooks SessionStart e SessionEnd via stdin. */
export type HookInput = {
  hook_event_name: "SessionStart" | "SessionEnd";
  session_id: string;
  transcript_path: string;
};
