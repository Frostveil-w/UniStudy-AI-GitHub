import type { HomeworkResult } from "./study";
import type { Mode } from "./schema";
// 跨设备消息只传已完成的题目与结果，服务凭据始终留在电脑。
export type SharedTurn = {
  id: number;
  q: string;
  img?: string;
  mode: Mode;
  result: HomeworkResult;
  revision: string;
};
export type LinkInfo = {
  addresses: { ip: string; name: string }[];
  running?: {
    ip: string;
    url: string;
    qr: string;
    certificateUrl: string;
    certificateQr: string;
    fingerprint: string;
    devices: number;
  };
};
export type SyncData = {
  active: boolean;
  session?: string;
  peers?: number;
  current?: { id: string; title?: string; offset?: number; page?: number };
  cursor?: number;
  turns?: SharedTurn[];
  revision?: string;
};
