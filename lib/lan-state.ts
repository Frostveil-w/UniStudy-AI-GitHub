import { sessionId } from "./session";
import { randomUUID } from "node:crypto";
import type { SharedTurn } from "./lan-types";
import type { HomeworkResult } from "./study";
import type { RequestData } from "./schema";
import type { z } from "zod";

// 单进程内共享。停止局域网服务时同步销毁本次会话的题图和解析。
export function newRoom(profile?: string) {
  return {
    session: randomUUID(),
    profile,
    sequence: 0,
    sample: {} as { page?: number; offset?: number },
    turns: [] as {
      book: string;
      device: string;
      value: SharedTurn;
      size: number;
      at: number;
    }[],
    online: new Map<string, number>(),
  };
}
export type Room = ReturnType<typeof newRoom>;
const root = globalThis as typeof globalThis & { studyRoom?: Room };
export const room = () => root.studyRoom;
export function setRoom(next?: Room) {
  root.studyRoom = next;
}
export function peers(r: Room) {
  for (const [id, at] of r.online)
    if (Date.now() - at > 15000) r.online.delete(id);
  return r.online.size;
}
export function trimRoom(r: Room) {
  let bytes = 0;
  for (let i = r.turns.length - 1; i >= 0; i--) {
    const e = r.turns[i];
    bytes += e.size;
    if (
      bytes > 24 * 1024 ** 2 ||
      Date.now() - e.at > 30 * 60 * 1000 ||
      r.turns.length - i > 12
    ) {
      r.turns.splice(0, i + 1);
      break;
    }
  }
}
export async function shareAnswer(
  r: Room | undefined,
  req: Request,
  q: z.infer<typeof RequestData>,
  image: File | undefined,
  result: HomeworkResult,
) {
  const device = req.headers.get("x-study-device");
  if (
    !r ||
    room() !== r ||
    r.profile !== sessionId(req) ||
    !device ||
    device.length > 64
  )
    return;
  const img = image
    ? "data:" +
      image.type +
      ";base64," +
      Buffer.from(await image.arrayBuffer()).toString("base64")
    : undefined;
  if (room() !== r) return;
  const value = {
    q: q.question,
    img,
    mode: q.mode,
    result,
    revision: req.headers.get("x-study-profile") || "default",
    id: ++r.sequence,
  };
  r.turns.push({
    book: q.book,
    device,
    value,
    size: Buffer.byteLength(JSON.stringify(value)),
    at: Date.now(),
  });
  trimRoom(r);
}
