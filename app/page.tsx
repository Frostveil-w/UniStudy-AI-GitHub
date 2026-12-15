import Workspace from "@/components/Workspace";
import { cookieName, publicSettings } from "@/lib/session";
import { cookies, headers } from "next/headers";
// 浏览器只接收模式名，不接触服务密钥。
export const dynamic = "force-dynamic";
export default async function Page() {
  const id = (await cookies()).get(cookieName)?.value;
  const phone = (await headers()).get("x-study-peer") === "phone";
  return <Workspace phone={phone} initial={publicSettings(id)} />;
}
