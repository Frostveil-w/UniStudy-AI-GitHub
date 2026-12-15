import type { MetadataRoute } from "next";
// 移动端以独立窗口启动，图标保留安全边距。
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "UniStudy AI",
    short_name: "UniStudy",
    lang: "zh-CN",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#6746e7",
    icons: [
      { src: "/app-192.png", type: "image/png", sizes: "192x192" },
      { src: "/app-512.png", type: "image/png", sizes: "512x512" },
      {
        src: "/app-512.png",
        type: "image/png",
        sizes: "512x512",
        purpose: "maskable",
      },
    ],
  };
}
