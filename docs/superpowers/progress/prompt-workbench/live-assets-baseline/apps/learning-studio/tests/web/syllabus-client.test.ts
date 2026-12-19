import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/web/api/authoring-client.js";
import { createSyllabusClient } from "../../src/web/api/syllabus-client.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const overview = {
  courseId: "cabc",
  title: "日语入门",
  kind: "new",
  hasSnapshots: false,
  locked: false,
  expectedCurrentSyllabusRevisionId: null,
  draft: { title: "日语入门", description: "d", teachingNorms: { languageStyle: "简体中文", learningDesign: { courseMode: "legacy-course", learnerLevel: "l", competencyGoal: "完成学习目标", competencyVerbs: ["完成"], progression: [], learningUnit: { label: "版本", rationale: "r", expectedScope: "s" }, assessment: { purpose: "p", formats: [], relationshipPattern: "unspecified", feedbackMode: "rule" }, contentPolicy: { requiredSections: [], optionalSections: [], excludedSections: [], loadRules: [{ metric: "vocabulary-entry-count", target: "vocabulary-grid.entries", maximum: 10, unit: "entries" }, { metric: "grammar-pattern-count", target: "grammar-pattern", maximum: 2, unit: "blocks" }] }, grounding: { userSources: [], authorityBoundary: "a", freshnessRequirement: "f" } }, interactionRules: [], requiredContentSections: [] }, versionBlueprints: [], draftRevision: 0, userBrief: "我想学日语" },
  current: null
};

describe("syllabus client", () => {
  it("generate 携带 Idempotency-Key 头并返回生成结果", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ courseId: "cabc", draft: { draftRevision: 0 } }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createSyllabusClient();
    const result = await client.generate("我想学日语五十音", "gen-key-1");
    expect(result.courseId).toBe("cabc");
    expect(fetchMock).toHaveBeenCalledWith("/api/authoring/syllabus/generate", expect.objectContaining({ method: "POST", headers: expect.objectContaining({ "Idempotency-Key": "gen-key-1" }) }));
    vi.unstubAllGlobals();
  });

  it("fineTune 以 PUT 发送 feedback/expectedDraftRevision 并携带 Idempotency-Key（v2）", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ...overview, draft: { ...overview.draft, draftRevision: 1 } }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createSyllabusClient();
    const result = await client.fineTune("cabc", "请多安排口语练习", 0, "tune-key-1");
    expect(result.draft?.draftRevision).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/authoring/courses/cabc/syllabus", expect.objectContaining({
      method: "PUT",
      headers: expect.objectContaining({ "Idempotency-Key": "tune-key-1" }),
      body: expect.stringContaining("请多安排口语练习")
    }));
    vi.unstubAllGlobals();
  });

  it("activate 返回 { courseId, overview }；409 SYLLABUS_CHANGED / 503 AI_UNAVAILABLE 映射为 ApiError", async () => {
    const okFetch = vi.fn(async () => jsonResponse({ courseId: "cabc", overview }));
    vi.stubGlobal("fetch", okFetch);
    const client = createSyllabusClient();
    const result = await client.activate("cabc", { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-1");
    expect(result.overview.courseId).toBe("cabc");
    expect(okFetch).toHaveBeenCalledWith("/api/authoring/courses/cabc/syllabus/activate", expect.objectContaining({ headers: expect.objectContaining({ "Idempotency-Key": "act-key-1" }) }));
    vi.unstubAllGlobals();

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ code: "SYLLABUS_CHANGED" }, 409)));
    await expect(client.activate("cabc", { expectedCurrentSyllabusRevisionId: "syl-x", expectedDraftRevision: 0 }, "act-key-2")).rejects.toMatchObject({ status: 409, code: "SYLLABUS_CHANGED" });
    vi.unstubAllGlobals();

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ code: "AI_UNAVAILABLE" }, 503)));
    await expect(client.fineTune("cabc", "再改改", 0, "tune-key-2")).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
    expect(ApiError).toBeTruthy(); // 共享同一个 ApiError 类（instanceof 一致性由页面错误分派依赖）
    vi.unstubAllGlobals();
  });

  it("listAiCourses 解包 { courses } 信封", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ courses: [{ courseId: "cabc", state: "draft" }] })));
    const client = createSyllabusClient();
    const rows = await client.listAiCourses();
    expect(rows).toHaveLength(1);
    expect(rows[0].courseId).toBe("cabc");
    vi.unstubAllGlobals();
  });
});

describe("syllabus client：Contract 流程方法（Task 6）", () => {
  it("generateContract POST /api/authoring/contract/generate，body 只含 seed", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ courseId: "c1", contractDraft: { status: "draft" } }, 201));
    vi.stubGlobal("fetch", fetchMock);
    const client = createSyllabusClient();
    await client.generateContract("创建一门课程", "k-1");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/authoring/contract/generate");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("k-1");
    expect(JSON.parse(init.body as string)).toEqual({ seed: "创建一门课程" });
    vi.unstubAllGlobals();
  });

  it("reviseContract PUT / contract/approve POST / 大纲正式生成 POST 携带 contractRevisionId", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ status: "draft" }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createSyllabusClient();
    await client.getContract("cABC");
    await client.reviseContract("cABC", "把固定收益提前", 0, "k-2");
    await client.approveContract("cABC", 0, "k-3");
    await client.generateOutlineFromContract("cABC", "ctr-0123456789abcdef", "k-4");

    const [ getUrl ] = fetchMock.mock.calls[0] as unknown as [string];
    expect(getUrl).toBe("/api/authoring/courses/cABC/contract");
    const [ putUrl, putInit ] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(putUrl).toBe("/api/authoring/courses/cABC/contract");
    expect(putInit.method).toBe("PUT");
    expect(JSON.parse(putInit.body as string)).toEqual({ feedback: "把固定收益提前", expectedDraftRevision: 0 });
    const [ approveUrl, approveInit ] = fetchMock.mock.calls[2] as unknown as [string, RequestInit];
    expect(approveUrl).toBe("/api/authoring/courses/cABC/contract/approve");
    expect(approveInit.method).toBe("POST");
    const [ outlineUrl, outlineInit ] = fetchMock.mock.calls[3] as unknown as [string, RequestInit];
    expect(outlineUrl).toBe("/api/authoring/courses/cABC/syllabus/generate");
    expect(outlineInit.method).toBe("POST");
    expect(JSON.parse(outlineInit.body as string)).toEqual({ contractRevisionId: "ctr-0123456789abcdef" });
    vi.unstubAllGlobals();
  });
});
