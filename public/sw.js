// 不缓存问答、教材、身份信息或应用页面。断开电脑时仅提供静态重试页。
self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET")
    return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(
          '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>UniStudy AI</title><main style="font:16px/1.8 system-ui;padding:12vh 8vw;color:#242039"><b style="color:#6746e7">UniStudy AI</b><h2>暂时无法连接电脑</h2><p>确认两台设备连接同一网络，并在电脑上开启手机连接。如果地址已变更，请重新扫码。</p><a href="/">重新连接</a></main></html>',
          {
            headers: {
              "content-type": "text/html;charset=utf-8",
              "cache-control": "no-store",
            },
          },
        ),
    ),
  );
});
