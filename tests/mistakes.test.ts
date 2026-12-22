import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { GET, POST, PATCH, DELETE } from "../app/api/mistakes/route";
import { example, sampleSolution } from "../lib/sample";
import { ankiCsv } from "../lib/anki";
import type { Mistake } from "../lib/mistakes";

const host = "127.0.0.1:3217",
  root = "http://" + host + "/api/mistakes";
const hint = sampleSolution("hint");
const draft = {
  bookId: "sample",
  questionSummary: example,
  matchedSections: hint.matched_sections,
  missingKnowledge: hint.missing_knowledge,
  solutionContent: hint.solution_content,
  mode: "hint" as const,
};
const operations = { POST, PATCH, DELETE };
function write(
  method: keyof typeof operations,
  data: object,
  headers: Record<string, string> = {},
) {
  const body = JSON.stringify(data);
  return operations[method](
    new Request(root, {
      method,
      body,
      headers: {
        host,
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(body)),
        ...headers,
      },
    }),
  );
}
function list(bookId = "sample", headers: Record<string, string> = {}) {
  return GET(
    new Request(root + "?bookId=" + encodeURIComponent(bookId), {
      headers: { host, ...headers },
    }),
  );
}
test("错题接口拒绝站外来源、路径越界、不完整数据和错页", async () => {
  assert.equal(
    (await list("sample", { origin: "https://example.org" })).status,
    403,
  );
  assert.equal((await list("../profiles")).status, 400);
  assert.equal(
    (await write("POST", draft, { host: "example.org" })).status,
    403,
  );
  assert.equal(
    (await write("POST", { ...draft, questionSummary: " " })).status,
    400,
  );
  assert.equal(
    (
      await write("POST", {
        ...draft,
        matchedSections: [{ ...hint.matched_sections[0], pdf_page: 0 }],
      })
    ).status,
    400,
  );
  assert.equal(
    (await write("POST", draft, { "content-length": "500000" })).status,
    413,
  );
});

test("错题分书持久化、并发去重、补全提示、掌握切换与删除", async (t) => {
  // 使用独立工作目录，不读写真实书架、错题与用户密钥。
  const cwd = process.cwd(),
    dir = await mkdtemp(path.join(tmpdir(), "study-notebook-"));
  const old = process.env;
  process.env = { ...old, AI_PROVIDER: "demo" };
  process.chdir(dir);
  const other = randomUUID();
  t.after(async () => {
    process.chdir(cwd);
    process.env = old;
    const folder = path.join(dir, ".data", "mistakes");
    for (const name of ["sample", other])
      await unlink(path.join(folder, name + ".json"));
    await rmdir(folder);
    await rmdir(path.dirname(folder));
    await rmdir(dir);
  });
  const a = await Promise.all([
    write("POST", draft),
    write("POST", draft),
    write("POST", { ...draft, questionSummary: "另一题" }),
  ]);
  const first: Mistake = await a[0].json();
  assert.equal(first.mastered, false);
  assert.equal(first.id, (await a[1].json()).id);
  const target = { bookId: "sample", id: first.id };
  assert.equal((await (await list()).json()).length, 2);
  assert.equal((await (await list(other)).json()).length, 0);
  assert.equal(
    (await write("DELETE", { ...target, bookId: other })).status,
    404,
  );
  assert.equal((await (await write("PATCH", target)).json()).mastered, true);
  const saved = JSON.parse(
    await readFile(".data/mistakes/sample.json", "utf8"),
  );
  assert.equal(saved.find((x: Mistake) => x.id === first.id).mastered, true);
  const full = await (
    await write("PATCH", { ...target, complete: true })
  ).json();
  assert.equal(full.solutionContent, sampleSolution("full").solution_content);
  assert.equal(full.mastered, true);
  assert.equal(
    (await (await write("PATCH", { ...target, mastered: false })).json())
      .mastered,
    false,
  );
  assert.equal((await write("DELETE", target)).status, 200);
  assert.equal((await write("DELETE", target)).status, 404);
  assert.equal((await (await list()).json()).length, 1);
  const next = await (await write("POST", { ...draft, bookId: other })).json();
  const address = { bookId: other, id: next.id, complete: true };
  assert.equal((await write("PATCH", address)).status, 400);
  process.env.AI_PROVIDER = "glm";
  process.env.GLM_API_KEY = "mock-key";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              solution_content: "完整推导",
              missing_knowledge: [],
            }),
          },
        },
      ],
    });
  });
  const completed = await (await write("PATCH", address)).json();
  assert.equal(completed.solutionContent, "完整推导");
  assert.deepEqual(completed.matchedSections, draft.matchedSections);
  assert.deepEqual(completed.missingKnowledge, draft.missingKnowledge);
  await write("PATCH", address);
  assert.equal(calls, 1);
  // 旧版将离线片段当成答案，读取后仍应保留原题、编号与掌握状态并支持补全。
  const legacy = {
    ...completed,
    mode: "full",
    mastered: true,
    solutionContent:
      "离线检索已找到相关教材片段。点击页码查看原文，配置模型后可生成个性化讲解。",
  };
  await writeFile(
    ".data/mistakes/" + other + ".json",
    JSON.stringify([legacy]),
  );
  const [pending] = await (await list(other)).json();
  assert.equal(pending.mode, "lookup");
  assert.equal(ankiCsv([pending], 2), "\uFEFFFront,Back\r\n\r\n");
  assert.equal(ankiCsv([pending, completed], 2), ankiCsv([completed], 2));
  const fixed = await (await write("PATCH", address)).json();
  assert.equal(fixed.id, next.id);
  assert.equal(fixed.mode, "full");
  assert.equal(fixed.mastered, true);
  assert.equal(calls, 2);
  await writeFile(".data/mistakes/sample.json", "{");
  assert.equal((await write("POST", draft)).status, 500);
  assert.equal(await readFile(".data/mistakes/sample.json", "utf8"), "{");
});

test("Anki 双列含 BOM，正确处理多行、逗号、引号、数学式与最新偏移", () => {
  const row: Mistake = {
    ...draft,
    mode: "full",
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    mastered: false,
    questionSummary: '求 "x",\n$x^2$',
    solutionContent: "第一步\n$$a=b$$",
    missingKnowledge: [
      { concept_name: "配方", formula_latex: "a^2", explanation: "展开" },
    ],
  };
  assert.ok(ankiCsv([{ ...row, mode: "hint" }], 12).includes("引导提示"));
  const csv = ankiCsv([row], 12);
  assert.equal(Buffer.from(csv).subarray(0, 3).toString("hex"), "efbbbf");
  assert.equal(
    csv,
    '\ufeffFront,Back\r\n"求 ""x"",\n\\(x^2\\)\n\n考点提示　第三章 · 拉格朗日中值定理 · P.132、配方","配方　\\(a^2\\)　展开\n\n第一步\n\\[a=b\\]"\r\n',
  );
  assert.ok(
    ankiCsv([{ ...row, questionSummary: "=1+1" }], 2).includes("\"'=1+1"),
  );
});
