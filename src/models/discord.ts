/** Conexão com o Discord, retornada por connectDiscord. */
export type Discord = {
  readonly closed: boolean;
  setActivity(activity: object): void;
};

/** Quadro recebido do Discord: opcode e payload já decodificado. */
export type Frame = { op: number; data: any };

/** Resultado de decode: quadros completos e bytes restantes de um quadro incompleto. */
export type Decoded = { frames: Frame[]; rest: Buffer };
