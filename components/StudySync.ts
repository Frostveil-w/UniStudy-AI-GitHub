import { useEffect, useRef, useState } from "react";
import type { Book } from "@/lib/schema";
import type { SharedTurn, SyncData } from "@/lib/lan-types";
import { shelf } from "./Bookshelf";

// 每个页面拥有独立来源编号，避免自己收到重复回答。
let device = "";
// 部分手机内核没有 randomUUID，仍可用浏览器的随机字节生成设备编号。
export function deviceId() {
  if (device) return device;
  if (typeof crypto.randomUUID === "function")
    return (device = crypto.randomUUID());
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return (device = Array.from(
    b,
    (v, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0"),
  ).join(""));
}
export function useStudySync(
  book: Book,
  restoring: boolean,
  phone: boolean,
  receive: (data: SyncData, other?: Book) => void,
) {
  const [connected, set] = useState(false),
    [online, count] = useState(0),
    [tick, wake] = useState(0);
  const listener = useRef(receive);
  listener.current = receive;
  const cursor = useRef({ book: "", session: "", cursor: 0 });
  useEffect(() => {
    if (restoring) return;
    let alive = true,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      let delay = phone ? 1800 : 4000;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const last = cursor.current;
        const res = await fetch("/api/sync", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            device: deviceId(),
            book: book.id,
            session: last.session,
            cursor: last.book === book.id ? last.cursor : 0,
          }),
          signal: controller.signal,
        });
        if (!alive) return;
        if (res.status === 401 && phone) {
          location.replace("/");
          return;
        }
        if (!res.ok) throw Error();
        const data: SyncData = await res.json();
        if (!alive) return;
        set(data.active);
        count(data.peers || 0);
        if (data.active) {
          delay = 1350;
          const current = data.current;
          let other: Book | undefined;
          if (
            current &&
            current.id !== book.id &&
            (book.saved || book.id === "sample") &&
            current.id !== "sample"
          ) {
            const state = await shelf({ action: "restore" });
            if (!alive) return;
            if (state.book?.id !== current.id) return;
            other = state.book;
          }
          cursor.current = {
            book: book.id,
            session: data.session!,
            cursor: data.cursor!,
          };
          listener.current(data, other);
        }
      } catch {
        if (alive) {
          set(false);
          count(0);
        }
      } finally {
        clearTimeout(timeout);
        if (alive) timer = setTimeout(poll, delay);
      }
    }
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [book.id, restoring, phone, tick]);
  return { connected, online, refresh: () => wake((n) => n + 1) };
}
export type Incoming = { book: string; turns: SharedTurn[] };
