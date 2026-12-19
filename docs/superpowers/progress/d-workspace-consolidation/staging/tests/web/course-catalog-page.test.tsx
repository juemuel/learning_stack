// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/web/app/App.js";
import type { AiCourseSummaryRow } from "../../src/shared/syllabus-contracts.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const DRAFT_ROW: AiCourseSummaryRow = {
  courseId: "c6d37ff92f5d0f5c8",
  title: "CFA Level 2 课程大纲",
  state: "draft",
  currentSyllabusRevisionId: null,
  draftRevision: 0,
  contractRevisionId: null,
  updatedAt: "2026-09-12T23:53:38.141Z"
};

const ACTIVATED_ROW: AiCourseSummaryRow = {
  courseId: "cfa-live-1",
  title: "区块链导论",
  state: "activated",
  currentSyllabusRevisionId: "syl-live-1",
  draftRevision: null,
  contractRevisionId: null,
  updatedAt: "2026-09-13T00:00:00.000Z"
};

const DRAFT_OVERVIEW = {
  courseId: DRAFT_ROW.courseId,
  title: DRAFT_ROW.title,
  kind: "new",
  hasSnapshots: false,
  locked: false,
  expectedCurrentSyllabusRevisionId: null,
  draft: {
    title: DRAFT_ROW.title,
    description: "面向 CFA Level 2 考生的系统性复习课程。",
    teachingNorms: {
      languageStyle: "专业严谨的金融教学语言",
      learningDesign: {
        courseMode: "legacy-course",
        learnerLevel: "l",
        competencyGoal: "完成学习目标",
        competencyVerbs: ["完成"],
        progression: [],
        learningUnit: { label: "版本", rationale: "r", expectedScope: "s" },
        assessment: { purpose: "p", formats: [], relationshipPattern: "unspecified", feedbackMode: "rule" },
        contentPolicy: { requiredSections: ["例题", "练习", "小结"], optionalSections: [], excludedSections: [], loadRules: [{ metric: "vocabulary-entry-count", target: "vocabulary-grid.entries", maximum: 10, unit: "entries" }, { metric: "grammar-pattern-count", target: "grammar-pattern", maximum: 2, unit: "blocks" }] },
        grounding: { userSources: [], authorityBoundary: "a", freshnessRequirement: "f" }
      },
      interactionRules: ["每个概念配一道检测题"],
      requiredContentSections: ["例题", "练习", "小结"]
    },
    versionBlueprints: [],
    draftRevision: 0,
    userBrief: "系统复习 CFA Level 2 十大科目"
  },
  current: null
};

type FetchOptions = { ai?: AiCourseSummaryRow[]; versionStatuses?: unknown; legacy?: unknown[]; statusFailure?: boolean };

function fetchMockFor(options: FetchOptions = {}): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/courses") {
      return json({ courses: options.legacy ?? [], scannedAt: "2026-09-14T00:00:00.000Z" });
    }
    if (url === "/api/authoring/syllabus/courses") {
      return json({ courses: options.ai ?? [] });
    }
    if (url.endsWith("/versions")) {
      if (options.statusFailure) return json({ code: "UNAVAILABLE" }, 503);
      return json(
        options.versionStatuses ?? {
          courseId: ACTIVATED_ROW.courseId,
          syllabusRevisionId: "syl-live-1",
          versions: [
            { blueprintId: "v1", title: "区块与哈希", hasSnapshot: true, completed: true },
            { blueprintId: "v2", title: "交易与签名", hasSnapshot: false, completed: false }
          ]
        }
      );
    }
    if (url === `/api/authoring/courses/${DRAFT_ROW.courseId}/syllabus`) {
      return json(DRAFT_OVERVIEW);
    }
    return json({ code: "NOT_FOUND" }, 404);
  });
}

async function renderCatalog(fetchMock: ReturnType<typeof vi.fn>): Promise<ReturnType<typeof userEvent.setup>> {
  vi.stubGlobal("fetch", fetchMock);
  render(<App />);
  const user = userEvent.setup();
  return user;
}

describe("learning catalog AI course links（S-B 修复：入口分流）", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
    cleanup();
    vi.unstubAllGlobals();
  });

  it("draft 课程链接到制作端大纲页，点击进入草稿审阅", async () => {
    const user = await renderCatalog(fetchMockFor({ ai: [DRAFT_ROW] }));

    const link = await screen.findByRole("link", { name: /CFA Level 2 课程大纲/ });
    expect(link).toHaveAttribute("href", `/author/syllabus/${DRAFT_ROW.courseId}`);
    expect(screen.getByText("大纲草稿中 · 前往审阅")).toBeInTheDocument();

    // 复现用户场景：重新打开「CFA Level 2 课程大纲」应进入草稿页而非 404
    await user.click(link);
    expect(await screen.findByRole("heading", { name: "大纲草稿 · 审阅" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "CFA Level 2 课程大纲" })).toBeInTheDocument();
  });

  it("activated 课程链接到课程总览页（版本清单入口），meta 提示下一步版本", async () => {
    await renderCatalog(fetchMockFor({ ai: [ACTIVATED_ROW] }));

    const link = await screen.findByRole("link", { name: /区块链导论/ });
    expect(link).toHaveAttribute("href", `/learn/courses/${ACTIVATED_ROW.courseId}`);
    await waitFor(() => {
      expect(screen.getByText("下一步：v2 · 查看版本总览")).toBeInTheDocument();
    });
  });

  it("全部版本已完成 → 仍可进入总览页，meta 显示完成态", async () => {
    const allCompleted = {
      courseId: ACTIVATED_ROW.courseId,
      syllabusRevisionId: "syl-live-1",
      versions: [{ blueprintId: "v1", title: "区块与哈希", hasSnapshot: true, completed: true }]
    };
    await renderCatalog(fetchMockFor({ ai: [ACTIVATED_ROW], versionStatuses: allCompleted }));

    expect(await screen.findByText("主线已全部完成 · 查看版本总览")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /区块链导论/ })).toHaveAttribute(
      "href",
      `/learn/courses/${ACTIVATED_ROW.courseId}`
    );
    // 完成态体现在 meta 文案中（上方已断言「主线已全部完成 · 查看版本总览」）
  });
});

const legacyCourse = { id: "cfa--level-1", title: "CFA Level I", sourcePath: "cfa/level-1", status: "in-progress", currentVersion: "v2", versions: [], legacyAssets: [], warningCount: 0 };
describe("same course identity overlay", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState({}, "", "/"); });
  it("shows one legacy-titled card for an activated same-ID syllabus", async () => {
    await renderCatalog(fetchMockFor({ legacy: [legacyCourse], ai: [{ ...ACTIVATED_ROW, courseId: "cfa--level-1", title: "Imported syllabus" }] }));
    await screen.findByText("下一步：v2 · 查看版本总览");
    expect(screen.getAllByRole("link", { name: /CFA Level I/ })).toHaveLength(1);
    expect(screen.queryByText("Imported syllabus")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "AI 课程" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /CFA Level I/ })).toHaveAttribute("href", "/learn/courses/cfa--level-1");
  });
  it("does not call unreadable activated status all completed", async () => {
    await renderCatalog(fetchMockFor({ ai: [ACTIVATED_ROW], statusFailure: true }));
    expect(await screen.findByText(/版本状态暂不可读/)).toBeInTheDocument();
    expect(screen.queryByText(/主线已全部完成/)).not.toBeInTheDocument();
  });
});
