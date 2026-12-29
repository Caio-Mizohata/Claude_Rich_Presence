// Protocolo IPC do Discord: opcode int32LE + tamanho int32LE + JSON.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Decoded, Discord, Frame } from "./models/discord.ts";

export const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 } as const;

/**
 * Monta um quadro do protocolo IPC: cabeçalho de 8 bytes (opcode e tamanho, int32LE) seguido do JSON.
 */
export function encode(op: number, payload: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(payload));
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/**
 * Extrai os quadros completos de um buffer. Bytes de um quadro incompleto voltam em `rest`,
 * para serem concatenados com o próximo chunk do socket.
 */
export function decode(buf: Buffer): Decoded {
  const frames: Frame[] = [];
  while (buf.length >= 8 && buf.length >= 8 + buf.readInt32LE(4)) {
    const end = 8 + buf.readInt32LE(4);
    frames.push({ op: buf.readInt32LE(0), data: JSON.parse(buf.toString("utf8", 8, end)) });
    buf = buf.subarray(end);
  }
  return { frames, rest: buf };
}

// abre a conexão com o discord
function open(path: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect(path, () => resolve(socket));
    socket.once("error", reject);
  });
}

/**
 * Onde o Discord cria o IPC: named pipes no Windows; no macOS, um socket na pasta temporária do usuário.
 */
function ipcDirs(): string[] {
  if (process.platform === "win32") return ["\\\\?\\pipe\\"];
  const dirs = [tmpdir()];
  if (process.platform === "darwin") {
    // TMPDIR pode faltar ou ter sido trocado no ambiente de quem iniciou o daemon
    try {
      dirs.push(execFileSync("getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" }).trim());
    } catch {}
  }
  return dirs;
}

/**
 * Tenta abrir discord-ipc-0 até discord-ipc-9, porque o Discord usa o primeiro livre.
 */
async function openPipe(): Promise<Socket> {
  const dirs = ipcDirs();
  for (let i = 0; i < 10; i++) {
    for (const dir of dirs) {
      try {
        // join() estragaria o prefixo \\?\ do Windows
        return await open(process.platform === "win32" ? `${dir}discord-ipc-${i}` : join(dir, `discord-ipc-${i}`));
      } catch {}
    }
  }
  throw new Error("Discord não está aberto (pipe discord-ipc não encontrado)");
}


/**
 * Conecta ao Discord e faz o handshake. Resolve só após o evento READY.
 * Erros de atividade chegam por onError, sem derrubar a conexão.
 */
export async function connectDiscord(clientId: string, onError: (msg: string) => void): Promise<Discord> {
  const socket = await openPipe();
  let buf: Buffer = Buffer.alloc(0);

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => fail("handshake sem resposta"), 10_000);
    const fail = (msg: string) => {
      clearTimeout(timeout);
      socket.destroy();
      reject(new Error(msg));
    };
    socket.on("error", (e) => fail(e.message));
    socket.on("close", () => fail("conexão fechada pelo Discord"));
    socket.on("data", (chunk: Buffer) => {
      const { frames, rest } = decode(Buffer.concat([buf, chunk]));
      buf = rest;
      for (const { op, data } of frames) {
        if (op === OP.PING) socket.write(encode(OP.PONG, data));
        else if (op === OP.CLOSE) fail(data.message ?? "Discord recusou a conexão");
        else if (data.evt === "ERROR") onError(data.data?.message ?? "erro do Discord");
        else if (data.evt === "READY") {
          clearTimeout(timeout);
          resolve();
        }
      }
    });
    socket.write(encode(OP.HANDSHAKE, { v: 1, client_id: clientId }));
  });

  return {
    get closed() {
      return socket.destroyed;
    },
    setActivity(activity) {
      socket.write(
        encode(OP.FRAME, { cmd: "SET_ACTIVITY", args: { pid: process.pid, activity }, nonce: randomUUID() }),
      );
    },
  };
}
