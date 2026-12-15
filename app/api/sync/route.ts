import { z } from "zod";
import { api } from "@/lib/http";
import { currentReading, localOnly } from "@/lib/library";
import { publicSettings, sessionId } from "@/lib/session";
import { peers, room, trimRoom } from "@/lib/lan-state";
export const runtime = "nodejs";
const query = z.strictObject({
  book: z.string().max(64),
  session: z.string().max(64),
  cursor: z.int().min(0),
  device: z.uuid(),
});
// 单次轮询只取同一本书中本设备未接收过的消息。切书后重新按书取最近记录。
export function POST(req: Request) {
  return api(req, 1024, async () => {
    localOnly(req);
    const linked = room();
    if (!linked || linked.profile !== sessionId(req)) return { active: false };
    const q = query.parse(await req.json());
    const cursor = q.session === linked.session ? q.cursor : 0;
    trimRoom(linked);
    const current = await currentReading();
    if (linked !== room()) return { active: false };
    const turns = linked.turns
      .filter(
        (t) =>
          t.book === q.book && t.device !== q.device && t.value.id > cursor,
      )
      .map((t) => t.value);
    return {
      active: true,
      session: linked.session,
      current,
      cursor: linked.sequence,
      turns,
      peers: peers(linked),
      revision: publicSettings(linked.profile).revision,
    };
  });
}
