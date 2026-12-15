import { POST as match } from "../match-book/route";
// 旧版客户端将 author 命名为 editor。
export async function POST(req: Request) {
  const res = await match(req);
  if (!res.ok) return res;
  const body = await res.json();
  return Response.json(
    { ...body, editor: body.author },
    { headers: { "Cache-Control": "no-store" } },
  );
}
