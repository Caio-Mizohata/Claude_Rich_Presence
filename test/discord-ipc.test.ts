import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { syncBuiltinESMExports } from "node:module";
import net, { type Socket } from "node:net";
import { test, type TestContext } from "node:test";
import { connectDiscord, decode, encode, OP } from "../src/discord-ipc.ts";
import type { Frame } from "../src/models/discord.ts";

const READY = encode(OP.FRAME, { evt: "READY" });
const noError = (msg: string) => assert.fail(`erro inesperado: ${msg}`);

/** Redireciona net.connect, para nunca falar com o Discord real. */
function redirect(t: TestContext, target: (path: string) => string): void {
  const real = net.connect as (path: string, cb: () => void) => Socket;
  t.mock.method(net, "connect", ((path: string, cb: () => void) => real(target(path), cb)) as typeof net.connect);
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
}

const missingPipe = () => `\\\\.\\pipe\\rp-test-${randomUUID()}`;

/** Discord falso em discord-ipc-<slot>. onFrame responde a cada quadro recebido. */
async function fakeDiscord(t: TestContext, onFrame: (frame: Frame, socket: Socket) => void, slot = 0) {
  const pipe = missingPipe();
  const received: Frame[] = [];
  const sockets: Socket[] = [];
  const server = net.createServer((socket) => {
    sockets.push(socket);
    let buf: Buffer = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("data", (chunk: Buffer) => {
      const { frames, rest } = decode(Buffer.concat([buf, chunk]));
      buf = rest;
      for (const frame of frames) {
        received.push(frame);
        server.emit("quadro");
        onFrame(frame, socket);
      }
    });
  });
  server.listen(pipe);
  await once(server, "listening");
  redirect(t, (path) => (path.endsWith(`discord-ipc-${slot}`) ? pipe : missingPipe()));
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  return {
    received,
    sockets,
    async waitFor(count: number) {
      while (received.length < count) await once(server, "quadro");
    },
  };
}

async function until(condition: () => boolean): Promise<void> {
  while (!condition()) await new Promise((resolve) => setTimeout(resolve, 5));
}

test("encode: cabeçalho traz opcode e tamanho em bytes, não em caracteres", () => {
  const buf = encode(OP.FRAME, "ção");
  assert.equal(buf.readInt32LE(0), OP.FRAME);
  assert.equal(buf.readInt32LE(4), Buffer.byteLength('"ção"'));
  assert.equal(buf.toString("utf8", 8), '"ção"');
});

test("decode: vários quadros, cabeçalho parcial e buffer vazio", () => {
  const { frames, rest } = decode(Buffer.concat([encode(1, { n: 1 }), encode(3, { n: 2 })]));
  assert.deepEqual(frames, [
    { op: 1, data: { n: 1 } },
    { op: 3, data: { n: 2 } },
  ]);
  assert.equal(rest.length, 0);
  assert.deepEqual(decode(Buffer.alloc(0)).frames, []);
  assert.equal(decode(Buffer.alloc(7)).rest.length, 7);
});

test("handshake e SET_ACTIVITY", { timeout: 5000 }, async (t) => {
  const fake = await fakeDiscord(t, ({ op }, socket) => {
    if (op === OP.HANDSHAKE) socket.write(READY);
  });
  const discord = await connectDiscord("123", noError);
  assert.equal(discord.closed, false);
  discord.setActivity({ details: "olá" });
  discord.setActivity({ details: "de novo" });
  await fake.waitFor(3);

  const [handshake, first, second] = fake.received;
  assert.deepEqual(handshake, { op: OP.HANDSHAKE, data: { v: 1, client_id: "123" } });
  assert.equal(first!.op, OP.FRAME);
  assert.equal(first!.data.cmd, "SET_ACTIVITY");
  assert.deepEqual(first!.data.args, { pid: process.pid, activity: { details: "olá" } });
  assert.notEqual(first!.data.nonce, second!.data.nonce);
});

test("usa o próximo pipe quando os primeiros não existem", { timeout: 5000 }, async (t) => {
  await fakeDiscord(t, (_, socket) => socket.write(READY), 3);
  assert.equal((await connectDiscord("123", noError)).closed, false);
});

test("READY dividido em dois chunks", { timeout: 5000 }, async (t) => {
  await fakeDiscord(t, (_, socket) => {
    socket.write(READY.subarray(0, 11));
    setTimeout(() => socket.write(READY.subarray(11)), 30);
  });
  await connectDiscord("123", noError);
});

test("responde PING com PONG de mesmo conteúdo", { timeout: 5000 }, async (t) => {
  const fake = await fakeDiscord(t, ({ op }, socket) => {
    if (op === OP.HANDSHAKE) socket.write(Buffer.concat([READY, encode(OP.PING, { n: 7 })]));
  });
  await connectDiscord("123", noError);
  await fake.waitFor(2);
  assert.deepEqual(fake.received[1], { op: OP.PONG, data: { n: 7 } });
});

test("evento ERROR vai para onError sem derrubar a conexão", { timeout: 5000 }, async (t) => {
  const error = encode(OP.FRAME, { evt: "ERROR", data: { message: "atividade inválida" } });
  await fakeDiscord(t, (_, socket) => socket.write(Buffer.concat([READY, error])));
  const errors: string[] = [];
  const discord = await connectDiscord("123", (msg) => errors.push(msg));
  await until(() => errors.length > 0);
  assert.deepEqual(errors, ["atividade inválida"]);
  assert.equal(discord.closed, false);
});

test("CLOSE no handshake rejeita com o motivo do Discord", { timeout: 5000 }, async (t) => {
  await fakeDiscord(t, (_, socket) => socket.write(encode(OP.CLOSE, { message: "Invalid Client ID" })));
  await assert.rejects(connectDiscord("0", noError), { message: "Invalid Client ID" });
});

test("conexão encerrada antes do READY rejeita", { timeout: 5000 }, async (t) => {
  await fakeDiscord(t, (_, socket) => socket.end());
  await assert.rejects(connectDiscord("123", noError), { message: "conexão fechada pelo Discord" });
});

test("closed vira true quando o Discord fecha depois do READY", { timeout: 5000 }, async (t) => {
  const fake = await fakeDiscord(t, (_, socket) => socket.write(READY));
  const discord = await connectDiscord("123", noError);
  fake.sockets[0]!.destroy();
  await until(() => discord.closed);
});

test("Discord fechado: erro explica que nenhum pipe foi encontrado", { timeout: 5000 }, async (t) => {
  redirect(t, missingPipe);
  await assert.rejects(connectDiscord("123", noError), /Discord não está aberto/);
});
