# UniStudy AI

面向大学课程的本地学习工作台，支持 PDF 阅读、教材定位、拍照答疑、公式解释、多文件资料整理、错题复习、Anki 导出和考前速查表。支持云端模型和 Ollama 本地模型，无需 API 密钥即可体验示例教材。

[v0.3.8 更新公告](./RELEASE-v0.3.8.md) · [快速开始](#运行与课堂演示) · [手机连接](#在手机上使用局域网版) · [模型配置](#接入智谱-glm-或其他-api) · [测试与构建](#检查与生产运行)

往期公告　[v0.3.7](./RELEASE-v0.3.7.md) · [v0.3.6](./RELEASE-v0.3.6.md) · [v0.3.5](./RELEASE-v0.3.5.md) · [v0.3.4](./RELEASE-v0.3.4.md) · [v0.3.3](./RELEASE-v0.3.3.md) · [v0.3.2](./RELEASE-v0.3.2.md) · [v0.3.1](./RELEASE-v0.3.1.md) · [v0.3.0](./RELEASE-v0.3.0.md)

## 项目目录

```text
unistudy-ai/
├─ app/
│  ├─ page.tsx、layout.tsx、globals.css    工作台入口和响应式样式
│  ├─ api/                                Next.js App Router，各目录内为 route.ts
│  │  ├─ match-book/                       课程推测与教材核对
│  │  ├─ search-pdf/                       公开 PDF 候选与来源
│  │  ├─ download-pdf/、books/download/    流式下载、校验、提取、建索引
│  │  ├─ library/、library/[id]/           本机书架与 PDF 分段读取
│  │  ├─ index/、index-status/              本地教材上传、页码校准、识别进度
│  │  ├─ solve-homework/                   题图识别、教材检索、提示或完整解答
│  │  ├─ mistakes/                         错题增删、掌握状态和按需补全解析
│  │  ├─ cheat-sheet/                      根据复习地图生成考前速查表
│  │  ├─ materials/                        临时文件提取与独立复习资料整理
│  │  ├─ map-outline/                      提纲提取与全书批量映射
│  │  ├─ lan/、sync/                      手机配对与阅读、题解同步
│  │  ├─ settings/                         模型、搜索与来源配置
│  │  └─ match/、solve/                    保留上一版接口
│  └─ downloads/[name]/route.ts            读取构建后新增的下载文件
├─ components/
│  ├─ PhoneLink.tsx、StudySync.ts                   连接面板与跨设备同步
│  ├─ Bookshelf.tsx                                切换、移除和校准保存
│  ├─ Workspace.tsx、Reader.tsx、OffsetControl.tsx   分栏、阅读、缩放与页码
│  ├─ Matcher.tsx、BookSearch.tsx                    教材管理、核对和下载
│  ├─ SheetPreview.tsx、sheet-pdf.ts               多页速查表预览、打印与 PDF 导出
│  ├─ Chat.tsx、Markdown.tsx、Exam.tsx               拍照搜题、复习地图与公式
│  ├─ MistakeBook.tsx、AnswerDetails.tsx           错题自测、共享的页码徽章和公式补充
│  ├─ ApiSettings.tsx、SearchSettings.tsx            网页配置入口
│  └─ SourceSettings.tsx、Persistence.tsx           来源开关与长期保存
├─ lib/
│  ├─ lan-gateway.ts、lan-certificate.ts、lan-state.ts  HTTPS、证书与连接状态
│  ├─ mistakes.ts、anki.ts                         错题持久化与 Anki 导出
│  ├─ library.ts                                    本机书架、教材改名、文件去重与恢复
│  ├─ chapters.ts、sheet-layout.ts                  章名识别、考点编号与 A4 双栏分页
│  ├─ catalog.ts、catalog-search.ts、profile.ts       书目排序、查询和加密配置
│  ├─ ai.ts、prompts.ts、providers.ts、session.ts     模型适配、提示词与会话
│  ├─ books.ts、search.ts、download.ts                搜索、候选筛选与下载
│  ├─ scan.ts、locator.ts                           扫描页识别、偏移建议与公式定位
│  ├─ retrieval.ts、outline-file.ts、outline.ts       PDF 索引、提纲解析与映射
│  └─ study.ts、schema.ts、http.ts                    Zod 契约与错误处理
├─ public/                                 示例 calculus.pdf、outline.md 和图标
├─ scripts/start.mjs                        Windows 启动端口选择及报错提示
├─ scripts/ocr.ps1                         Windows 本机文字识别
├─ scripts/launch.mjs、setup.mjs            Windows 启动检查和依赖修复
├─ scripts/assets.mjs                      安装时复制 PDF.js Worker、字体和映射表
├─ tests/                                  Node 测试，第三方 API 使用模拟响应
├─ solve.schema.json、outline.schema.json   题解、复习地图的完整响应 Schema
├─ .env.example                             可选配置模板，密钥留空
└─ 启动应用.cmd                            Windows 启动脚本
```

## 运行与课堂演示

项目采用 Next.js App Router、React、TypeScript、Tailwind CSS、Lucide、react-pdf 和 KaTeX。使用带 npm 的 Node.js 24.15 或更新的 24.x 版本。在项目根目录运行以下命令。首次安装需要联网，安装脚本会准备本地 PDF.js 资源。

```sh
npm ci
npm run dev
```

打开 [本地工作台](http://127.0.0.1:3000)。Windows 也可双击 **启动应用.cmd**，该脚本优先使用 [3217 端口](http://127.0.0.1:3217)，被占用时会自动尝试 3218 至 3227，请以窗口显示的本机地址为准。两种启动方式任选一种。

**Windows 首次启动**　先检查 Node.js 版本与 npm，再安装依赖、构建工作台、启动服务。安装和构建期间每 10 秒打印等待时间。未完成就关闭了窗口，可重新双击启动脚本。它会检查安装标记、锁文件、Windows 构建组件和 PDF 阅读资源，必要时复用 npm 缓存重新安装。请等原安装进程结束后再试。若仍缺少组件，请检查网络、磁盘空间和 npm 脚本设置。

1. 无密钥打开示例教材。点击右栏示例题解中的课本 P.142，左侧会定位到 PDF 第 144 页。示例文件用于展示交互，只有部分页面包含具体教学内容。
2. 切到 **期末划重点**，点击 **填入示例考纲**，也可拖入 [示例提纲](public/outline.md)。生成地图，点击罗尔定理核对印刷第 141 页，勾选已复习。未定位的傅里叶变换会显示检索提示。
3. 在阅读器顶部修改偏移量。计算规则为 PDF 物理页 = 课本印刷页 + 偏移量。例如 PDF 第 144 页在 +12 时显示为课本 P.132。校准只改变标签，点击后仍跳到原文所在页。全书采用一个固定偏移量。
4. 点击左上角教材名，选择 **更换教材 · 智能匹配**。填写学校、专业、课程。选 **不是这本** 可补充教师、封面特征或完整书名 / ISBN。选 **确认是这本** 自动查找公开 PDF。核对标题、来源和授权后再点击 **下载并打开**。也可随时使用 **上传教材**。
5. 开启视觉模型后，拖入或粘贴 PNG、JPEG、WebP 题图（最大 6 MB），或直接输入题目。选提示模式时要求模型仅给切入点和易错点。完整解答模式要求推导和结论。公式用行内或行间 LaTeX，结果支持 Markdown。

默认演示模式支持预置示例、真实 PDF 提取、关键词检索和本地提纲匹配。它不会调用模型推断任意题目或识图。查找教材会向已启用的服务发送书目信息。完全离线演示时使用 demo 模式，在教材来源中关掉所有选项并保存，直接上传本地 PDF。

## 在手机上使用局域网版

**首次连接**

1. 用电脑启动生产版。Windows 双击 **启动应用.cmd**，首次运行自动构建。覆盖旧源码时先停止旧服务，执行 `npm ci` 和 `npm run build` 后再启动。也可以构建后运行 `npm start -- -p 3217`。保持电脑开机且服务运行。
2. 两台设备连同一个可信 Wi-Fi。电脑打开启动窗口显示的地址（默认 [3217](http://127.0.0.1:3217)），点 **手机连接**，选择 WLAN，设置本次专用密码（至少 8 位），点 **开启局域网连接**。不要使用其他账户的密码。
3. 在 **首次使用 · 证书** 中获取公开证书。推荐在电脑下载 UniStudy.cer，通过可信方式传给自己的手机。扫码下载时务必在安装前核对电脑显示的 SHA-256 指纹。若不一致，停止安装。切勿安装来历不明的根证书或忽略浏览器证书警告。
4. 安卓可在系统设置搜索「安装 CA 证书」。iPhone 安装描述文件后按 [Apple 说明](https://support.apple.com/zh-cn/102390) 在「设置 → 通用 → 关于本机 → 证书信任设置」中开启对本机证书的信任。设备策略不允许安装时请继续使用电脑端。
5. 电脑切换到 **扫码登录**，手机用系统浏览器扫码并输入本次密码。进入后可在 iPhone Safari 分享菜单或安卓 Chrome 菜单中选 **添加到主屏幕**。安装入口取决于浏览器支持。桌面图标仍需要连接电脑，离线只显示重连页。地址变化后重新配对并更新图标。

**手机阅读兼容模式**

从手机入口登录后，电脑按需把书架和示例 PDF 渲染成高清 JPEG（长边 1920 像素），手机只加载当前和附近几页。适用于无法直接渲染 PDF 的移动浏览器。图片保留在电脑内存，最多缓存 8 页，空闲一分钟后释放。原书、OCR 文本、页码偏移、跳转和缩放仍然可用。图片模式不能直接选中原文。电脑端默认使用 react-pdf，也可用 [兼容阅读](http://127.0.0.1:3217/?reader=compat) 检查单页图像。

单页加载失败可点 **重新加载此页**。服务重启后先在电脑重新开启手机连接，手机刷新页面并重新登录。只要地址和证书没有变化，就可以沿用原有证书。

**同步范围与权限**

- 书架、当前教材、物理页和偏移共用电脑的副本。停滚后保存，前台正常网络下约 1 至 2 秒更新，双方同时操作以服务器最后保存的值为准。示例教材的校准和阅读进度仅在本次连接内共享。
- 在电脑端配置支持图片的模型，例如智谱 GLM 视觉模型。手机选 **AI 学习助手 → 拍照搜题**，拍照或选图后发送，电脑显示同一份题图和解析。识图和解答使用电脑所选服务的额度。演示模式支持文字定位，无法识别真实题图。
- 按教材分发成功的问答，连接期间最多保留最近 12 条、30 分钟、24 MiB，关闭连接后清空服务器同步队列。页面上已显示的内容仍可见，书签、复习勾选与未发送的草稿各端独立。
- 登录设备可以阅读全部教材、上传文件并调用电脑配置的 AI 和搜索服务。密钥、移除教材、重新识别与连接管理留在电脑端。只向自己的设备开放。手机在 **设备连接** 面板退出，或在电脑上点 **关闭连接并退出所有设备**。单次登录最长 12 小时。关闭连接或重启服务会撤销会话，下次开启时重新设密码。

**网络与数据**

- 默认只监听电脑回环端口 3217。开启后所选私网网卡的 3218 端口仅提供公开证书，3219 端口提供 HTTPS 工作台，限同一 IPv4 子网。程序不会修改防火墙。扫码超时请检查是否选中正确网卡、Windows 专用网络是否允许该应用、路由器是否隔离无线客户端。不要向公网映射端口。
- 每个 IP 单独签发证书，服务器证书有效期 365 天。签发时丢弃根签名私钥，服务器私钥和证书保存在 `.data/lan/`，请勿分享。IP 变化或证书重新签发后需要重新核对并安装。停止使用后请从手机移除对应的证书或描述文件。

## 考前 A4 速查表

按章节生成时，遇到文字层缺失的公式符号，应用会依据已核实的定理条件显示公式，无法可靠还原时提示核对原页。长考点名会沿用核心概念的易错提示，打印时保留原题名。

复习提纲每行写一个考点。可以附加“适用条件”“常见易错点”等要求，本地检索会优先核对完整标题，再尝试定位核心概念。页码表示相关教材内容的位置，具体要求是否全部覆盖请对照原书确认。

1. 在 **期末划重点** 留空提纲，力学与热学教材可直接选 **一键生成力学与热学 A4 速查表**。本机逐项核对 24 个通用考点，匹配后附公式与适用条件。页码由当前教材的正文决定，公式来自本地复习卡片，考点范围以老师要求为准。其他教材有可用章节时，可按前 24 个章节标题生成。
2. 有老师的提纲时，粘贴或上传后选 **按提纲一键生成 A4 速查表**。仍可先生成复习地图再点 **生成考前 A4 速查表**。在线匹配会向已配置的模型分批发送教材和提纲，整理时再发送考点与摘要，可能产生费用。未通过正文校验的模型引用不会直接采用，系统会独立在本地重新检索。离线模式核对题干、别名、小标题与相邻页，未找到依据时保留空页码。可点击「本地复核未定位项」补查，保留已有定位和复习进度。
3. 预览默认使用中号字和 **自动分页**。可选小号字，也可以在 **页数** 中选择更多页。无法容纳所有条目的页数会标为“放不下”。每页先读左栏，再读右栏。考点序号跨页连续，教材章号和引用页码保留原值。
4. 点条目旁的 × 可移除考点，也可以撤销或全部恢复。需要压缩时可选 **精简至一页，保留高频**，它会换用小号字并按优先级删减。高频项过多时仍会分页。单条考点或公式过长时，请根据界面提示调整。关闭再打开预览会保留本次调整，重新生成或重新打开教材会重置。这些操作不影响复习地图和勾选进度。
5. 点 **下载 PDF**，浏览器会将全部页面生成一份约 300 dpi 的图像 PDF。如需选中文字，可用 **打印 / 另存为 PDF**。建议选 A4 纵向、100% 缩放，关闭浏览器额外的页眉页脚，并核对打印预览和应用内的页数是否一致。手机浏览器未提供打印功能时请改用电脑。

## 错题本和 Anki 卡片

只有教材定位或检索提示的回答显示为「教材检索」。收藏后标为「待解析」，展开卡片即可在配置模型后生成完整解析。Anki 导出会跳过待解析题，全部待解析时导出按钮不可用。旧版误存的固定离线提示也会自动识别。

1. 打开教材，点题解下方的 **收藏到错题本**。每本教材单独保存。对于拍照题，题干会带上提问时识别出来的文字，错题文件不保存原始图片。相同教材内题干相同的收藏会合并，已有完整解析时再次收藏提示不会覆盖它。
2. 切换到 **错题本**。选择全部、未掌握或已掌握，先独立作答，再点 **查看解析与补充公式**。点击章节徽章跳到 PDF 物理页，印刷页标签会随偏移变化。点 **标为已掌握** 可更新状态，再点一次可撤销。删除前需要确认。
3. 引导模式只保存当次提示。展开后可点 **生成完整解析**，调用当前选用的模型，可能产生费用。示例教材中的预置例题在 demo 模式可离线补全。普通收藏、筛选、删除、标记和导出均无需配置模型。
4. 点击 **导出 Anki 卡片 (.csv)** 下载当前筛选的题目。文件采用 UTF-8 BOM，第一行是 Front 和 Back 列名。导入时使用逗号分隔，跳过表头，将 Front 映射至正面、Back 映射至背面。正面提供题干、考点与最新页码，背面提供补充公式和已保存的解析。若题目仍标有「仅提示」，导出时背面会注明引导提示。要导出完整答案，请先补全对应题目。

每本教材的数据文件位于 `.data/mistakes/<bookId>.json`，示例教材编号为 sample。项目在电脑上按教材编号存储明文学习记录，登录局域网的设备也能查看、修改和删除这些记录。请保管好本机项目、配对密码和导出的 CSV。移除教材不会自动删除错题文件，重新上传导致教材编号改变时不会自动关联旧记录。迁移时同时保留书架和错题目录。

## 本机书架

电脑端导入 PDF 时可以填写 **教材名称**。已有教材可点击顶部书名，选择书名旁的铅笔图标，输入新名称后点 **保存**。改名不会重命名原文件，也不会重置阅读位置或页码偏移量。重复上传同一份文件默认沿用已保存的名称。

点击 **上传教材 → 加载教材**，工作台会把 PDF 副本和页码偏移保存到当前项目的 `.data/library/`，没有自动过期时间。每本书的偏移单独保存，手动调整和点击 OCR 建议均会即时生效。再次上传内容相同的文件会复用已有条目，默认沿用原校准值。刷新网页或重启应用时会自动恢复最近选择的教材。每本书的 PDF 物理页保存在电脑书架，浏览器本地记录用于兼容旧版。

扫描识别失败、不可用或没有识别出正文时，重新上传同一份 PDF 会重试识别。也可以点击顶部书名 → **重新识别教材**，直接使用本机书架中保存的文件。手动重试会重新识别全部扫描页，识别期间可继续阅读。已运行的任务不会重复启动。页码偏移在保存后同步更新，重试无需重新校准。

点击顶部书名打开 **本机书架**，可切换教材或确认移除指定副本。移除操作保留原文件，OCR 缓存独立管理。选择示例教材后，启动时会继续显示示例。联机期间下载的教材直接加入书架。单机下载的文件可通过上传本地 PDF 加入书架。

默认只在本机提供书架，开启手机连接后可在已登录的设备使用。同一项目的本机浏览器共享 PDF、偏移和上次选择，API 配置仍按浏览器管理。文件和书架清单以明文保存在项目目录内，请只在信任的电脑上使用。更新程序或迁移时请保留 `.data/library/`，不要把 `.data/` 一起打包分享。

## 直接找书与多来源设置

点击左上角教材名，进入 **教材来源**。可以同时开启多个来源，全部关闭后仍能上传本地教材。返回 **按书名或 ISBN 找书**，例如输入 Calculus Volume 1。课程匹配后的确认页和结果页也有同一个设置入口。已启用的来源分别请求，单一来源不可用时保留其他可用结果。

| 来源 | 行为 |
| --- | --- |
| Internet Archive、OpenStax | 按书目及公开许可筛选候选。OpenStax 用英文标题匹配[官方目录](https://openstax.org/apps/cms/api/books)，仅输入 ISBN 时跳过此项 |
| Serper、Tavily | 先在 API 设置 → 联网搜索分别保存密钥，随后可同时选用。其他问答与教材推测只使用最后保存的搜索服务 |
| Open Library | 用[公开检索接口](https://openlibrary.org/dev/docs/api/search)核对作品。年份为首次出版年份，作品可能聚合多个版本。点击书目可查看详情 |
| Z-Library | 默认关闭。可使用可信的外部书目检索地址，或连接单独运行的本机书目服务。仅核对元数据，未实现代理登录或资源下载 |
| 学校图书馆 | 填写自己学校的 HTTPS 书目检索页。登录、借阅留在图书馆网站进行 |

**站外入口**　在「教材管理 → 教材来源」启用相应开关，或在查找结果下方直接配置。Z-Library 填可信的 HTTPS 域名，按书名生成 `/s/关键词` 链接。学校图书馆可填官网首页或检索模板，如 `https://lib.example.edu.cn/search?q={query}`，兼容原来的 `{q}`。馆藏检索优先使用 ISBN，无有效 ISBN 时用书名。点击图书馆入口会尝试复制关键词，浏览器拒绝时可手动复制。学校名仅用于当前工作台的入口搜索，不随配置保存。

请核对域名，不要填含账号、密码、Cookie 或令牌的链接。应用不请求或代理登录这些网页。请在站外完成登录和授权核对，将可合法使用的 PDF 拖入导入区，点击「加载教材」，打开后在阅读器顶部核对印刷页码偏移量。

**可选的本机书目查询**　兼容第三方 [zlibrary-api 的 HTTP 书目协议](https://github.com/nassim-arifette/zlibrary-api/blob/main/docs/http-api.md)。若已安装并信任该服务，可使用其匿名模式 `zlib-cli serve --anonymous`。在教材来源填写本机服务提供的 Bearer 令牌。服务器仅请求固定回环地址 `127.0.0.1` 上的 GET /v1/search，默认端口 8000，可在环境配置 ZLIBRARY_LOCAL_PORT。无需向本应用提交 Z 站账号、密码或 Cookie。此组件不随源码包安装，第三方可用性取决于服务和网络。没有本机服务时只填站外检索地址即可。

书目记录按 ISBN、书名、作者、版本匹配情况排列。可点击 **导入 PDF** 选择相应的本地授权文件，再校准页码、加载教材。每个来源返回的书目不一定包含所有字段，建议核对版本。

## 接入智谱 GLM 或其他 API

**网页设置**　点击顶部 **API 设置 → 智谱 GLM**，选择 **GLM-4.6V-Flash · 视觉理解**，粘贴[智谱 API Key](https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys)，可先测试连接，再点 **保存并启用**。支持切换到 GLM-4.6V、GLM-4.6V-FlashX 或 GLM-4V-Flash。测试连接会发起一次简短的 JSON 请求，图片识别请用实际题图验证。点击 **联网搜索** 单独配置 Serper 或 Tavily。智谱和通用兼容接口使用独立搜索服务联网。

**长期保存设置**　首次保存默认开启，模型、搜索密钥、来源及本机书目令牌共用一个开关。点击保存时，服务器用 AES-256-GCM 将浏览器配置加密写入项目的 `.data/profiles/`，不改写 .env.local。解密凭据由同一浏览器的 HttpOnly、SameSite=Strict Cookie 持有。重新打开工作台时续期，Cookie 请求期限 400 天，实际保留时长由浏览器决定。保持同一主机名和浏览器，重启程序后可继续使用。切换浏览器、清除站点数据、丢失加密文件或 Cookie 到期后需重新配置。仅在信任的个人设备使用。

关闭长期保存并点保存，会删除当前长期副本，改为最长 8 小时的临时会话，重启即清空。移除模型密钥、移除网页搜索密钥或清除本机书目令牌会更新相应配置。不要分享 .data、Cookie 或含密钥的 .env.local。需要与浏览器无关的固定设置时使用下方环境变量。

**环境变量配置**　如需固定配置，把项目根目录的 [配置模板](.env.example) 复制为 `.env.local`，修改后重启服务。请勿提交或分享填写过密钥的文件。智谱和 Serper 的最简配置如下。

```dotenv
AI_PROVIDER=glm
GLM_MODEL=glm-4.6v-flash
GLM_API_KEY=
SEARCH_PROVIDER=serper
SERPER_API_KEY=
ARCHIVE_SEARCH=true
```

| AI_PROVIDER | 密钥 | 模型和说明 |
| --- | --- | --- |
| demo | 无 | 演示模式 |
| glm | GLM_API_KEY，也接受 ZHIPU_API_KEY | GLM_MODEL，默认 glm-4.6v-flash，参见[智谱视觉模型说明](https://docs.bigmodel.cn/cn/guide/models/vlm/glm-4.6v) |
| gemini | GEMINI_API_KEY | GEMINI_MODEL，使用 [Google AI Studio](https://aistudio.google.com/apikey) |
| deepseek | DEEPSEEK_API_KEY | DEEPSEEK_MODEL，使用 [DeepSeek 控制台](https://platform.deepseek.com/api_keys)，本应用将 deepseek-v4-pro 按纯文本处理 |
| openai | OPENAI_API_KEY | OPENAI_MODEL，使用 [OpenAI 控制台](https://platform.openai.com/api-keys) |
| compatible | COMPATIBLE_API_KEY | COMPATIBLE_MODEL 和 COMPATIBLE_BASE_URL，使用可信服务的 HTTPS 基址，不含 /chat/completions。若不支持 JSON 模式，设 COMPATIBLE_JSON_MODE=false |

`SEARCH_PROVIDER=auto` 优先读取 [Serper](https://serper.dev/) 的 SERPER_API_KEY，其次读取 [Tavily](https://app.tavily.com/) 的 TAVILY_API_KEY。可显式选择 serper、tavily 或 off。off 关闭独立搜索引擎。部分模型在匹配教材或主动开启联网答题时会使用自身的联网工具。免费模型和试用额度以账户实际权限为准，测试、推理和搜索可能计费。

## 接口与数据

除注明 GET 的接口外均使用 POST。JSON 请求设置 Content-Type 为 application/json。上传用 FormData，浏览器自动提供边界和长度。错误响应含 `error` 字段，状态码用于区分输入无效、候选过期、文件过大、上游失败等情况。

| 路径 | 请求 | 成功响应 |
| --- | --- | --- |
| /api/match-book | school、major、course，可加 teacher、feature、direct、rejected | title、author、publisher、edition、isbn、reason 和封面、来源、演示标记 |
| /api/search-pdf | title，可加 author、isbn、edition | candidates 仅包含可下载候选，records 为书目，portals 为站外入口，warnings 为独立来源错误 |
| /api/download-pdf 或 /api/books/download | 上一步返回的 id，十分钟内有效 | 本地 url、索引 id、count、offset、sections、empty |
| /api/index | 原始 application/pdf 请求体和查询参数 physical、printed，也兼容表单 pdf、physical、printed | 索引 id、count、offset、sections、empty、textPages、scan，网页通过 X-Study-Title 发送 URI 编码的标题以加入本机书架，电脑端显式指定新名称时加 customTitle=1，未传标题时仅生成临时索引 |
| /api/library | action 取 restore、list、select、page、offset、rename、rescan 或 remove。除 restore、list 外均传 id。保存阅读位置或偏移时另传 page 或 offset，电脑端改名时另传 title | items 书架清单，恢复、打开和重新识别时另返回 book |
| GET /api/preview/[id]/[page] | 书架 UUID 或 sample，PDF 物理页码 | 单页 JPEG，局域网需登录 |
| GET /api/library/[id] | 本机书架条目的 UUID，支持单段 Range | PDF 文件流或指定字节段 |
| /api/index-status | 教材 ID，JSON 对象 `{"book":"上传返回的 id"}` | textPages、empty、scan（含识别进度及建议偏移） |
| /api/explain-selection | POST JSON 含 bookId、物理页 pageNumber，selectedText 与 imageBase64 二选一 | plain_translation、symbol_breakdown（symbol、meaning、unit_or_domain）、intuition_tip |
| /api/solve-homework | JSON 含 book、question、mode，可加 offset、web、context。图片请求用表单 data 存上述 JSON 字符串，image 存题图 | [题解 Schema](solve.schema.json) 中的 matched_sections、missing_knowledge、solution_content、demo、sources，图片题另有可选 recognized_question |
| GET /api/mistakes?bookId=sample | bookId 传 sample 或书架 UUID | 当前教材的错题数组，按创建时间倒序 |
| POST /api/mistakes | bookId、questionSummary、matchedSections、missingKnowledge、solutionContent 和可选 mode（hint 或 full） | 新增或已存在的错题，含 id、createdAt 和 mastered |
| PATCH /api/mistakes | bookId、id，可传 mastered 布尔值，省略时切换状态。单独传 complete 为 true 时补全提示 | 更新后的记录 |
| DELETE /api/mistakes | JSON 传 bookId 和 id | 已删除的 id |
| /api/cheat-sheet | POST JSON，传复习地图的 topics 及可选 sections（name、page），也可直接传地图 | markdown 为 Markdown + LaTeX 文档，items 为可删减条目，demo 表示离线整理，restored 为模型漏项时补回的数量 |
| /api/map-outline | JSON 含 book、text，可加 offset。上传时用表单 book、text、offset、file，可合并正文和文件 | [复习地图 Schema](outline.schema.json) 中的 topics、demo、batches |
| /api/lan | 电脑本机使用，X-Study-Desktop 取 1，action 为 info、enable 或 disable，开启时带 ip 和 password | 可选网卡、二维码、指纹和在线设备数 |
| /api/sync | device、book、session、cursor，题解接口用 X-Study-Device 标识发送端 | 连接状态、当前教材和进度、游标、新增问答 |
| /api/settings | GET 读取脱敏配置，POST 管理与测试配置。save、search、sources 可传 persist 布尔值 | 当前选用的服务与模型等公开状态 |

book 填索引 id 或内置的 sample。mode 取 hint 或 full。GET /api/solve-homework 和 GET /api/map-outline 可直接读取对应的 JSON Schema。旧版 /api/match 与 /api/solve 继续提供兼容响应。

在本地工作台打开浏览器控制台，可用下面的请求查看页码对齐结果。

```js
// 默认演示模式下用示例教材验证检索和偏移量。
const response = await fetch("/api/map-outline", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ book: "sample", offset: 2, text: "罗尔定理\n傅里叶变换" })
})
console.log(await response.json())
```

## 实现边界与数据去向

- **公开书目**　并行检索带 filetype:pdf 的搜索结果和 [Internet Archive](https://archive.org/advancedsearch.php)。根据公开许可线索、开放教材站点或已核准的 PDF_ALLOWED_HOSTS 域名初筛。来源筛选无法确认每份文件的具体授权或版次，请自行核对。下载接口只收候选编号，检查 HTTPS、目标地址、跳转、响应类型、大小和 PDF 签名。单机下载成功后文件留在 public/downloads，可通过本机链接访问，按需清理。
- **索引**　教材 PDF 上传及下载最大 200 MB（209715200 字节）、2000 页，每页最多索引前 10000 字符，总量上限 350 万字符。逐页提取文字和章节，保留实际页号。用户本地上传的原书不会写入公开目录。内存索引最多缓存 6 本，空闲约 1 小时或服务重启后，书架教材可从磁盘自动重建索引。
- **扫描版教材**　Windows 上遇到多页缺少文字时，服务会在后台用系统 OCR 逐页识别，优先用简体中文。等待右栏进度完成，再查页或生成复习地图。若识别失败，请检查系统中文 OCR 语言包和 Windows PowerShell，或上传自带文字层的文件。此功能针对教材，考纲 PDF 仍需带文字层。
- **公式定位**　可问“罗尔定理在哪一页”或“式（3.2）在哪一页”。文本直接命中时由本机返回页码和原文片段。点击引用跳转。若有多页一致的页码证据，右栏会给出偏移建议，核对后点击校准。例如示例 PDF 第 144 页对应印刷第 142 页，偏移为 +2。公式符号容易识别错误，建议优先查名称或编号，最终核对原图。
- **识别缓存**　OCR 不调用云端服务，不改动原书。完整识别后的文本和页码线索会加密缓存在 `.data/ocr/`，密钥由原 PDF 内容派生。重新载入同一文件可复用缓存。持有同一文件的人可以解密对应缓存，请勿分享该目录。可在停服后移除该目录清除缓存。设置 `LOCAL_OCR=false` 可停止新识别，现有缓存仍会读取。
- **搜题**　题图由视觉模型提取题干和检索词，关键词检索返回相关页面。所选模型接收题目、必要的对话与命中片段。启用联网时还会向搜索服务或模型工具发送查询。模型输出经 Zod 校验，后端剔除候选范围外的引用并重算页码。请对照原文核实解答。
- **资料整理**　多文件按来源轮流选择要点，优先保留公式、适用条件与易错提示。短材料可能超出目标比例。受篇幅和原文质量限制，摘要可能省略细节，建议打开来源核对。在「期末划重点」选择「资料整理」，可混选 PDF 和 PPTX，单份 100 MB，最多 12 份、合计 300 MB，合计正文最多 120 万字符。电脑端逐份提取 PDF 文字及 PPTX 幻灯片文字，Windows 可调用已有 OCR 识别扫描 PDF。图像型课件可先转为 PDF。临时资料不写入书架或教材 OCR 缓存。独立整理不加载教材或聊天上下文。AI 模式仅发送所选材料的正文、编号和页号，长文件分批提炼后合并，可能产生多次调用费用。演示模式或「本地摘录」按页选取原文，无外部调用。结果可下载 Markdown 或打印为 PDF，刷新前请保存。
- **复习篇幅**　极简速记、精华复习、详细整理分别以精简 80–90%、60–75%、30–50% 为目标，默认精华复习。模型合并跨文件近义内容，本地合并重复条目和出处，按必背、公式、易错、重点、理解分组。各版本在同一批要点上取舍，切换不额外调用模型。比例为去掉空白、重复页眉页脚及来源等后的字符数估算，短资料、长课件和公式密集材料可能超出目标区间。默认隐藏来源，开启后分组显示页码，下载及打印跟随当前选项。
- **复习地图**　提纲支持混选 TXT、MD、PDF、PPTX 和 DOCX，单份 100 MB，最多 12 份、合计 300 MB，提纲合计最多 16000 字符，建议每行一项，支持 3.2、3.2.1 等章节编号，最多 60 项。在线生成会向所选模型提交提纲及分批的整本教材索引文字。仅提交允许发给该服务的材料。先调用一次拆解考点、提取检索短语，再逐批对齐。对尚未命中且召回候选的考点，必要时每 7 项再进行一次片段复核，可能产生额外费用。连接测试只核验一条简短 JSON。若拆解响应格式异常，系统尝试按原文分行。某一批响应被截断或有无效条目时，保留已验证的引用，对缺少引用的考点使用本地检索，并在结果页说明。也可选择“仅用本地教材生成地图”，跳过外部模型。默认每批 45000 字符、最多 48 批，可调 OUTLINE_BATCH_CHARS 和 OUTLINE_MAX_BATCHES，长书可能耗时且费用较高。核验每个命中页的原文片段，未找到依据时两个页码为 null 并给出 external_tips。覆盖状态 `coverage` 为 `full`、`partial` 或 `unverified`，跨页时 `adjacent_pdf_page` 给出相邻物理页。未定位不代表教材没有讲解。重要性按考纲标注，未给出的考频不作推测。
- **刷新恢复**　同一标签页按教材使用浏览器会话存储，保留当前文字问答、最近 10 组历史对话、提纲、复习地图和勾选进度。文件生成的地图恢复后可以编辑考点文字。原始题图、上传附件、书签及速查表排版不随刷新恢复。关闭标签页后不保证保留这些会话数据，请提前导出重要资料。书架和错题本仍按原方式保存在本机。
- **部署**　适用于个人多设备、单 Node.js 进程和可写磁盘。公开部署前需另行实现身份验证、资源隔离、持久化和调用限额。

## 提交源码前

本地密钥、教材、错题、配置和证书请留在本机。项目已忽略 .env.local、.data/、public/downloads/ 及构建缓存。提交前用 `git status --short` 检查待提交文件。发布源码时不要打包运行过的整个目录。

## 检查与生产运行

```sh
npm run check
npm test
npm run build
npm start
```

启动生产服务前请先停止占用同一端口的开发服务。测试覆盖多来源书目排序、长期保存和移除、本地 PDF 建索引、校准、题解结构校验、视觉请求、搜索和下载、四种提纲文件、全文批处理与引用校验。测试中的模拟响应不验证真实账户的余额、模型权限和限速。

### 本地模型与显卡推荐

打开「API 设置 → 本地模型」，检测的是运行 Next.js 的电脑。若 Ollama 离线，请从 [官网](https://ollama.com/download) 安装并启动，再点「重新检测连接」。自动检测优先使用显存最大的一张 NVIDIA 显卡，驱动预留不足 0.12 GB 时按标称容量推荐。Windows 备用检测可能低估显存，统一内存设备请为操作系统预留空间再手动选档。

下载大小和建议上下文仅供参考，不会强制改变 Ollama 的上下文设置。下载进度按分层展示，切换前会确认模型存在。下载需要访问模型仓库，本地推理不需要云端密钥。联网搜索仍会单独请求配置的搜索服务。切回云端时可继续使用原先保存的密钥。

管理接口仅限电脑本机。GET /api/ollama?action=detect 检测硬件，GET /api/ollama?action=status 获取已安装模型。POST /api/ollama/pull 接收 JSON 字段 model 和可选 baseUrl，返回逐行 JSON。页面地址只允许本机回环或管理员在 OLLAMA_BASE_URL 指定的服务，允许省略 /v1。可选用 AI_PROVIDER=ollama 和 OLLAMA_MODEL=qwen3.5:9b 作为服务器默认配置。

### 公式与符号助手

在阅读器顶部打开“公式助手”（窄屏显示扫描文字图标）。文字版可在同页内划选最多 4000 个字符。扫描版、公式排版复杂的页面或手机兼容阅读器可拖动框选，预览后点击“AI 解释”。关闭卡片可继续选择，退出助手即可恢复普通阅读。

该功能复用 API 设置，框选需要支持图片的模型。选区只在确认后提交，模型收到选中文字或框选截图，以及物理页对应的可用正文、前一页结尾与后一页开头各最多 1500 个字符。扫描页没有 OCR 文本时仍可解释截图。接口支持 JPEG、PNG 或 WebP 的 Base64 或 data URL，解码后不超过 3 MB。解释不写入聊天记录。
