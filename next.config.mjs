// 服务端直接加载 PDF.js，避免打包器重写它的 worker 路径。
export default {
  devIndicators: false,
  serverExternalPackages: [
    "pdfjs-dist",
    "@napi-rs/canvas",
    "node-forge",
    "qrcode",
  ],
};
