import net from "node:net";

interface StoredKey {
  value: string;
  expiresAt: number | null;
}

interface ZSetMember {
  member: string;
  score: number;
}

/**
 * Minimal RESP2 TCP broker used ONLY when REDIS_URL is not configured locally.
 * Enables real `ioredis` pub/sub, sorted-set rate limiting, and SET NX locks over TCP.
 */
export class EmbeddedRespBroker {
  private server: net.Server | null = null;
  private port = 0;
  private kv = new Map<string, StoredKey>();
  private zsets = new Map<string, ZSetMember[]>();
  private lists = new Map<string, string[]>();
  private channels = new Map<string, Set<net.Socket>>();

  async start(): Promise<string> {
    if (this.server && this.port > 0) {
      return `redis://127.0.0.1:${this.port}`;
    }

    this.server = net.createServer((socket) => this.handleConnection(socket));
    await new Promise<void>((resolve) => {
      this.server!.listen(0, "127.0.0.1", () => {
        const addr = this.server!.address() as net.AddressInfo;
        this.port = addr.port;
        resolve();
      });
    });

    return `redis://127.0.0.1:${this.port}`;
  }

  async stop(): Promise<void> {
    for (const subs of this.channels.values()) {
      for (const s of subs) s.destroy();
    }
    this.channels.clear();
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
      this.server = null;
    }
  }

  private handleConnection(socket: net.Socket) {
    let buffer = Buffer.alloc(0);
    const subscribedTo = new Set<string>();

    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length > 0) {
        const parsed = parseRespCommand(buffer);
        if (!parsed) break;
        buffer = buffer.subarray(parsed.bytesRead);
        this.executeCommand(socket, parsed.args, subscribedTo);
      }
    });

    socket.on("close", () => {
      for (const ch of subscribedTo) {
        this.channels.get(ch)?.delete(socket);
      }
    });
    socket.on("error", () => {});
  }

  private executeCommand(
    socket: net.Socket,
    args: string[],
    subscribedTo: Set<string>
  ) {
    if (args.length === 0) return;
    const cmd = args[0].toUpperCase();

    switch (cmd) {
      case "PING": {
        const msg = args[1];
        if (subscribedTo.size > 0) {
          socket.write(encodeArray(["pong", msg || ""]));
        } else {
          socket.write(msg ? encodeBulk(msg) : "+PONG\r\n");
        }
        return;
      }
      case "QUIT": {
        socket.write("+OK\r\n");
        socket.end();
        return;
      }
      case "CLIENT":
      case "SELECT":
      case "AUTH": {
        socket.write("+OK\r\n");
        return;
      }
      case "INFO": {
        socket.write(encodeBulk("# Server\r\nredis_version:7.0.0-embedded\r\n"));
        return;
      }
      case "SUBSCRIBE": {
        for (let i = 1; i < args.length; i++) {
          const ch = args[i];
          if (!this.channels.has(ch)) this.channels.set(ch, new Set());
          this.channels.get(ch)!.add(socket);
          subscribedTo.add(ch);
          socket.write(encodeArray(["subscribe", ch, subscribedTo.size]));
        }
        return;
      }
      case "UNSUBSCRIBE": {
        const targets = args.length > 1 ? args.slice(1) : Array.from(subscribedTo);
        for (const ch of targets) {
          this.channels.get(ch)?.delete(socket);
          subscribedTo.delete(ch);
          socket.write(encodeArray(["unsubscribe", ch, subscribedTo.size]));
        }
        return;
      }
      case "PUBLISH": {
        const ch = args[1];
        const message = args[2] ?? "";
        const subs = this.channels.get(ch);
        let delivered = 0;
        if (subs) {
          const frame = encodeArray(["message", ch, message]);
          for (const sub of subs) {
            if (!sub.destroyed) {
              sub.write(frame);
              delivered += 1;
            }
          }
        }
        socket.write(`:${delivered}\r\n`);
        return;
      }
      case "GET": {
        const key = args[1];
        const entry = this.getValidKey(key);
        socket.write(entry ? encodeBulk(entry.value) : "$-1\r\n");
        return;
      }
      case "SET": {
        const key = args[1];
        const value = args[2] ?? "";
        let nx = false;
        let ttlMs: number | null = null;
        for (let i = 3; i < args.length; i++) {
          const opt = args[i].toUpperCase();
          if (opt === "NX") nx = true;
          else if (opt === "PX" && args[i + 1]) {
            ttlMs = Number(args[++i]);
          } else if (opt === "EX" && args[i + 1]) {
            ttlMs = Number(args[++i]) * 1000;
          }
        }
        if (nx && this.getValidKey(key)) {
          socket.write("$-1\r\n");
          return;
        }
        this.kv.set(key, {
          value,
          expiresAt: ttlMs ? Date.now() + ttlMs : null,
        });
        socket.write("+OK\r\n");
        return;
      }
      case "DEL": {
        let count = 0;
        for (let i = 1; i < args.length; i++) {
          const k = args[i];
          if (this.kv.delete(k)) count += 1;
          if (this.zsets.delete(k)) count += 1;
          if (this.lists.delete(k)) count += 1;
        }
        socket.write(`:${count}\r\n`);
        return;
      }
      case "EXPIRE": {
        socket.write(":1\r\n");
        return;
      }
      case "ZADD": {
        const key = args[1];
        const list = this.zsets.get(key) || [];
        let added = 0;
        for (let i = 2; i + 1 < args.length; i += 2) {
          const score = Number(args[i]);
          const member = args[i + 1];
          const existing = list.find((m) => m.member === member);
          if (existing) {
            existing.score = score;
          } else {
            list.push({ member, score });
            added += 1;
          }
        }
        list.sort((a, b) => a.score - b.score);
        this.zsets.set(key, list);
        socket.write(`:${added}\r\n`);
        return;
      }
      case "ZREMRANGEBYSCORE": {
        const key = args[1];
        const min = parseBound(args[2]);
        const max = parseBound(args[3]);
        const list = this.zsets.get(key) || [];
        const kept = list.filter((m) => m.score < min || m.score > max);
        const removed = list.length - kept.length;
        this.zsets.set(key, kept);
        socket.write(`:${removed}\r\n`);
        return;
      }
      case "ZCARD": {
        const key = args[1];
        socket.write(`:${(this.zsets.get(key) || []).length}\r\n`);
        return;
      }
      case "RPUSH": {
        const key = args[1];
        const list = this.lists.get(key) || [];
        for (let i = 2; i < args.length; i++) list.push(args[i]);
        this.lists.set(key, list);
        socket.write(`:${list.length}\r\n`);
        return;
      }
      case "LTRIM": {
        const key = args[1];
        const list = this.lists.get(key) || [];
        let start = Number(args[2]);
        let stop = Number(args[3]);
        if (start < 0) start = Math.max(0, list.length + start);
        if (stop < 0) stop = list.length + stop;
        this.lists.set(key, list.slice(start, stop + 1));
        socket.write("+OK\r\n");
        return;
      }
      case "LRANGE": {
        const key = args[1];
        const list = this.lists.get(key) || [];
        let start = Number(args[2]);
        let stop = Number(args[3]);
        if (start < 0) start = Math.max(0, list.length + start);
        if (stop < 0) stop = list.length + stop;
        socket.write(encodeArray(list.slice(start, stop + 1)));
        return;
      }
      default: {
        socket.write(`-ERR unsupported command '${cmd}'\r\n`);
      }
    }
  }

  private getValidKey(key: string): StoredKey | null {
    const entry = this.kv.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && Date.now() > entry.expiresAt) {
      this.kv.delete(key);
      return null;
    }
    return entry;
  }
}

function parseBound(raw: string): number {
  if (raw === "-inf") return -Infinity;
  if (raw === "+inf" || raw === "inf") return Infinity;
  return Number(raw);
}

function encodeBulk(str: string): string {
  const bytes = Buffer.byteLength(str, "utf8");
  return `$${bytes}\r\n${str}\r\n`;
}

function encodeArray(items: Array<string | number>): string {
  let out = `*${items.length}\r\n`;
  for (const item of items) {
    if (typeof item === "number") out += `:${item}\r\n`;
    else out += encodeBulk(item);
  }
  return out;
}

function parseRespCommand(
  buf: Buffer
): { args: string[]; bytesRead: number } | null {
  const firstLineEnd = buf.indexOf("\r\n");
  if (firstLineEnd === -1) return null;

  if (buf[0] !== 42 /* '*' */) {
    const line = buf.subarray(0, firstLineEnd).toString("utf8").trim();
    return { args: line.split(/\s+/), bytesRead: firstLineEnd + 2 };
  }

  const count = Number(buf.subarray(1, firstLineEnd).toString("utf8"));
  let offset = firstLineEnd + 2;
  const args: string[] = [];

  for (let i = 0; i < count; i++) {
    if (offset >= buf.length || buf[offset] !== 36 /* '$' */) return null;
    const lenEnd = buf.indexOf("\r\n", offset);
    if (lenEnd === -1) return null;
    const len = Number(buf.subarray(offset + 1, lenEnd).toString("utf8"));
    offset = lenEnd + 2;
    if (offset + len + 2 > buf.length) return null;
    args.push(buf.subarray(offset, offset + len).toString("utf8"));
    offset += len + 2;
  }

  return { args, bytesRead: offset };
}
