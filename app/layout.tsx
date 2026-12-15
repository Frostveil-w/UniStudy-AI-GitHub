import "./globals.css";
import "katex/dist/katex.min.css";
import "react-pdf/dist/Page/TextLayer.css";
// 中文语言标记使浏览器正确选择中文字形和断行规则。
export const metadata = {
  icons: { apple: "/app-192.png" },
  appleWebApp: { capable: true, title: "UniStudy AI" },
  title: "UniStudy AI · 学习工作台",
  description: "对照教材，逐步理解每一道题。",
};
export const viewport = { themeColor: "#6746e7" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
