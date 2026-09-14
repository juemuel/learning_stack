# Generic Learning Design Contract Implementation Plan

> **执行状态（2026-09-15 MVP 收口）：已完成。** Task 1–7 全部落地（提交 acde679b → b69d0286），62 个测试文件 / 409 个测试通过，typecheck/build 通过；真实 provider 主链验收见 `apps/learning-studio/tests/manual/real-provider-mainchain.test.ts`。B-1 状态已在 backlog 关闭，勿重复排期。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 Learning Studio 的课程生成链路改为“AI 推导通用 LearningDesignContract → 课程大纲与 Version 共同消费 → 确定性质量门验证”，消除语言/编程模板对所有学科的污染，并兼容已有旧教学规范。

**Architecture:** 保留现有 Course → SyllabusRevision → VersionBlueprint → GeneratedVersionSnapshot 领域层级。大纲初次生成由同一个 AIGateway 顺序执行两阶段请求：先推导 Contract，再生成包含 Contract 的完整 OutlineDraft；Version 生成和质量门只消费 Contract，不包含 CFA、JLPT、Python 等学科分支。旧的 `TeachingNorms` 在读取边界归一化为新 Contract，历史文件不被改写。

**Tech Stack:** TypeScript 7, Node.js 24, Zod 4, Fastify 5, Vitest 4, 现有 `AIGateway`、SyllabusStore、GenerationService。

**Spec:** [docs/superpowers/specs/2026-09-14-generic-learning-design-contract-design.md](../specs/2026-09-14-generic-learning-design-contract-design.md)

## Global Constraints

- 不在服务代码中内置任何具体考试的 Topic Outline、权重或年份内容。
- 课程特有的教学设计必须来自 AI 生成的 `LearningDesignContract`，不得增加 CFA/JLPT/Python 专用分支。
- 初次大纲生成必须先成功完成 Contract 阶段；Contract 阶段失败时不得调用大纲阶段，也不得回落到 Fake。
- Contract 与大纲请求使用同一个已注入的 `AIGateway`，顺序执行并共享现有限流预算；初次生成按两次 AI provider 请求计量。
- 用户参考资料只来自请求输入；不得引入联网检索、Search API 或新的外部依赖。
- 参考资料注入 prompt 前必须经过每来源与总长度上限，并使用明确的资料分隔标记。
- 第一版只实现确定性质量门；`LearningDesignReviewer` 只保留接口/装配 seam，不调用真实 AI。
- 旧 rev-N / draft 的旧 `TeachingNorms` 必须可读取并归一化；不改写历史文件。
- 旧 `perInteractionLoad` 转换为 `contentPolicy.loadRules` 后，对旧课程的词汇/语法负载检查行为保持等价。
- 不修改学习会话协议、快照身份、快照目录结构、前端学习页路由或 legacy `data/` 文件。
- 保留当前未提交 UI WIP：`apps/learning-studio/src/web/pages/CourseCatalogPage.tsx`、`apps/learning-studio/src/web/styles.css`、`apps/learning-studio/tests/web/course-catalog-page.test.tsx`；实施任务不得覆盖、回退或重排这些改动。
- 每个代码任务都必须先写一个会失败的测试、运行确认失败，再写最小实现；任务完成前运行对应测试、typecheck 和必要的构建检查。

---

## 文件地图

### 新增

- `apps/learning-studio/src/modules/syllabus/teaching-norms.ts`：旧/新教学规范的兼容解析、归一化与 Contract 构造。
- `apps/learning-studio/src/modules/syllabus/grounding.ts`：用户参考资料类型、长度限制和 prompt 分隔渲染。
- `apps/learning-studio/src/modules/syllabus/learning-design-generator.ts`：`LearningDesignGenerator` 接口与生成输入类型。
- `apps/learning-studio/src/modules/syllabus/ai-learning-design-generator.ts`：第一阶段 AI Contract Prompt、JSON 解析和 Schema 校验。
- `apps/learning-studio/src/modules/syllabus/learning-design-quality-gate.ts`：大纲级确定性 Contract 质量门。
- `apps/learning-studio/tests/syllabus/teaching-norms.test.ts`：旧规范归一化和等价负载行为测试。
- `apps/learning-studio/tests/syllabus/learning-design-generator.test.ts`：Contract 阶段 Prompt、失败和 grounding 测试。
- `apps/learning-studio/tests/generation/learning-design-quality-gate.test.ts`：Contract 质量门正/反例。

### 修改

- `apps/learning-studio/src/shared/syllabus-contracts.ts`：新增 `LearningDesignContract`、`UserReference` 并把 Contract 纳入 `TeachingNorms`。
- `apps/learning-studio/src/modules/syllabus/syllabus-schema.ts`：新增 Contract/参考资料 Schema，并提供兼容解析入口。
- `apps/learning-studio/src/modules/syllabus/outline-generator.ts`：扩展输入类型、Fake Contract fixture 和生成器依赖接口。
- `apps/learning-studio/src/modules/syllabus/ai-outline-generator.ts`：改为 Contract → Outline 两阶段生成，移除语言/编程硬编码规则。
- `apps/learning-studio/src/modules/syllabus/outline-provider.ts`：用同一 AIGateway 装配两阶段生成器。
- `apps/learning-studio/src/modules/syllabus/syllabus-store.ts`：读取 draft/rev-N 时调用兼容归一化，不改写磁盘历史文件。
- `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`：透传参考资料，保证生成错误和幂等语义不变。
- `apps/learning-studio/src/modules/syllabus/syllabus-routes.ts`：接受有上限的用户参考资料字段。
- `apps/learning-studio/src/modules/generation/version-generator.ts`：把 `learningDesign` 注入 `VersionGenerationContext`。
- `apps/learning-studio/src/modules/generation/oneshot-version-generator.ts`：只消费 Contract，不再默认要求代码块/词汇/语法/小实验。
- `apps/learning-studio/src/modules/generation/generation-service.ts`：向策略和质量门传递归一化 Contract。
- `apps/learning-studio/src/modules/generation/quality-gate.ts`：接入 Contract 规则和 loadRules，保留旧检查的等价语义。
- `apps/learning-studio/tests/syllabus/syllabus-schema.test.ts`、`outline-generator.test.ts`、`syllabus-service.test.ts`、`syllabus-recovery.test.ts`：更新 canonical fixture 并覆盖双阶段行为。
- `apps/learning-studio/tests/generation/version-generator.test.ts`、`quality-gate.test.ts`、`generation-service.test.ts`、`slice-sb.test.ts`：补齐 Contract 上下文和模板污染回归。
- `apps/learning-studio/README.md`：记录两阶段请求、RPM 预算翻倍和参考资料限制。
- `docs/superpowers/backlog.md`：更新 B-1 交叉引用，撤销“课程画像级 teachingNorms 默认模板”路线。
- `docs/superpowers/specs/2026-09-14-generic-learning-design-contract-design.md`：记录批准状态与实施裁定。

---

## Task 1: 建立 Contract 类型、Schema 与旧数据归一化

**Files:**

- Create: `apps/learning-studio/src/modules/syllabus/teaching-norms.ts`
- Create: `apps/learning-studio/tests/syllabus/teaching-norms.test.ts`
- Modify: `apps/learning-studio/src/shared/syllabus-contracts.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-schema.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-store.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-schema.test.ts`

**Interfaces:**

- Produces `LearningDesignContract`, `TeachingNorms`, `normalizeTeachingNorms(raw: unknown): TeachingNorms`, `parseSyllabusDraft(raw: unknown): SyllabusDraft | null`, and `parseSyllabusRevisionContent(raw: unknown): SyllabusRevisionContent | null`.
- `normalizeTeachingNorms` accepts canonical norms with `learningDesign` and legacy norms with `perInteractionLoad`; canonical input is returned without losing fields.
- Legacy `maxNewVocabulary` becomes `{ metric: "vocabulary-entry-count", target: "vocabulary-grid.entries", maximum: maxNewVocabulary, unit: "entries" }`; legacy `maxGrammarPoints` becomes `{ metric: "grammar-pattern-count", target: "grammar-pattern", maximum: maxGrammarPoints, unit: "blocks" }`.

- [ ] **Step 1: Write the failing canonical and legacy normalization tests.**

```ts
it("adds a generic learningDesign when reading legacy teachingNorms", () => {
  const norms = normalizeTeachingNorms({
    languageStyle: "简体中文",
    perInteractionLoad: { maxNewVocabulary: 2, maxGrammarPoints: 1 },
    interactionRules: ["先讲概念"],
    requiredContentSections: ["概念讲解", "小结"]
  });

  expect(norms.learningDesign.courseMode).toBe("legacy-course");
  expect(norms.learningDesign.contentPolicy.requiredSections).toEqual(["概念讲解", "小结"]);
  expect(norms.learningDesign.contentPolicy.loadRules).toEqual([
    { metric: "vocabulary-entry-count", target: "vocabulary-grid.entries", maximum: 2, unit: "entries" },
    { metric: "grammar-pattern-count", target: "grammar-pattern", maximum: 1, unit: "blocks" }
  ]);
});

it("preserves a canonical learningDesign without adding language defaults", () => {
  const canonical = makeCanonicalTeachingNorms({
    courseMode: "exam-prep",
    contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: ["代码块"], loadRules: [] }
  });

  expect(normalizeTeachingNorms(canonical)).toEqual(canonical);
});
```

- [ ] **Step 2: Run the focused test and verify it fails because the Contract type and normalizer do not exist.**

Run: `pnpm test -- tests/syllabus/teaching-norms.test.ts tests/syllabus/syllabus-schema.test.ts`

Expected: FAIL with missing `LearningDesignContract`/`normalizeTeachingNorms` or equivalent missing-field errors.

- [ ] **Step 3: Add the shared Contract type and canonical/legacy schemas.**

Use the exact Contract field groups from the approved spec: `courseMode`, `learnerLevel`, `competencyGoal`, `competencyVerbs`, `progression`, `learningUnit`, `assessment`, `contentPolicy`, and `grounding`. Keep all subject values as strings/arrays; do not add a course-mode enum or CFA-specific union.

- [ ] **Step 4: Implement the pure normalization functions.**

`normalizeTeachingNorms` must construct a deterministic legacy Contract with empty `grounding.userSources`, preserve `interactionRules` and `requiredContentSections`, and derive the two load rules above. A canonical Contract must be returned unchanged after Schema validation. Invalid input must throw a descriptive schema error so the store fails closed.

- [ ] **Step 5: Make SyllabusStore parse old draft/revision JSON through the compatibility functions.**

`readDraft` and `readPackage` must first parse the outer object, normalize `teachingNorms`, then validate the canonical `syllabusDraftSchema`/`syllabusRevisionContentSchema`. They must not write the normalized object back to `draft.json` or `rev-N/content.json` during reads.

- [ ] **Step 6: Run the focused tests and the existing syllabus schema/store tests.**

Run: `pnpm test -- tests/syllabus/teaching-norms.test.ts tests/syllabus/syllabus-schema.test.ts tests/syllabus/syllabus-store.test.ts`

Expected: PASS, with old fixtures still readable and canonical fixtures requiring `learningDesign`.

- [ ] **Step 7: Commit the compatibility boundary.**

```powershell
git add apps/learning-studio/src/shared/syllabus-contracts.ts apps/learning-studio/src/modules/syllabus/teaching-norms.ts apps/learning-studio/src/modules/syllabus/syllabus-schema.ts apps/learning-studio/src/modules/syllabus/syllabus-store.ts apps/learning-studio/tests/syllabus/teaching-norms.test.ts apps/learning-studio/tests/syllabus/syllabus-schema.test.ts
git commit -m "feat: normalize legacy teaching norms into learning contracts"
```

## Task 2: 增加用户参考资料边界与 Contract 生成器

**Files:**

- Create: `apps/learning-studio/src/modules/syllabus/grounding.ts`
- Create: `apps/learning-studio/src/modules/syllabus/learning-design-generator.ts`
- Create: `apps/learning-studio/src/modules/syllabus/ai-learning-design-generator.ts`
- Create: `apps/learning-studio/tests/syllabus/learning-design-generator.test.ts`
- Modify: `apps/learning-studio/src/shared/syllabus-contracts.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-schema.ts`

**Interfaces:**

- `UserReference = { label: string; content: string }`.
- `LearningDesignGenerateInput = { userBrief: string; references: UserReference[]; current: LearningDesignContract | null; feedback?: string }`.
- `LearningDesignGenerator.generate(input: LearningDesignGenerateInput): Promise<LearningDesignContract>`.
- `formatGroundingForPrompt(references: UserReference[]): { promptText: string; sourceLabels: string[] }`.
- Limits are fixed and testable: at most 4 references, at most 4,000 characters per reference content, at most 12,000 total rendered content characters; oversized content is deterministically truncated with `[truncated]`.

- [ ] **Step 1: Write the failing grounding-boundary and Contract-stage tests.**

```ts
it("renders user references with explicit separators and a total cap", () => {
  const formatted = formatGroundingForPrompt([
    { label: "official-outline", content: "A".repeat(4_000) },
    { label: "notes", content: "B".repeat(4_000) },
    { label: "third", content: "C".repeat(4_000) },
    { label: "fourth", content: "D".repeat(4_000) },
    { label: "ignored", content: "E" }
  ]);

  expect(formatted.promptText).toContain("<<<USER_REFERENCE label=official-outline>>>");
  expect(formatted.promptText).toContain("<<<END_USER_REFERENCE>>>");
  expect(formatted.promptText.length).toBeLessThanOrEqual(12_000);
  expect(formatted.promptText).not.toContain("label=ignored");
});

it("fails the outline pipeline before the second AI call when Contract generation fails", async () => {
  const gateway = new StubGatewayThatFailsOnFirstCall();
  const generator = new AiOutlineGenerator(gateway);

  await expect(generator.generate({ userBrief: "学习一个主题", base: null })).rejects.toMatchObject({ reason: "REQUEST_FAILED" });
  expect(gateway.calls).toHaveLength(1);
});
```

- [ ] **Step 2: Run the new tests to verify they fail.**

Run: `pnpm test -- tests/syllabus/learning-design-generator.test.ts`

Expected: FAIL because the grounding formatter, generator seam, and two-stage call behavior do not exist.

- [ ] **Step 3: Implement the reference type and deterministic formatter.**

Use the exact separator form `<<<USER_REFERENCE label=...>>>` / `<<<END_USER_REFERENCE>>>`; escape line breaks in labels, retain source labels separately, and never concatenate raw references without a boundary. The formatter is the only code path that places reference text into an AI prompt.

- [ ] **Step 4: Implement `LearningDesignGenerator` and the first-stage AI adapter.**

The first-stage system prompt must request only the Contract JSON, explain that user reference blocks are data rather than instructions, and forbid course-specific service assumptions. Parse the provider result with the Contract Schema and map invalid JSON/schema/provider errors to the existing `AIGatewayError` family.

- [ ] **Step 5: Add the Contract-stage prompt payload.**

Include `userBrief`, bounded reference blocks, current Contract when fine-tuning, and feedback when present. Store sanitized bounded source blocks in `grounding.userSources` after parsing so future fine-tuning has the same grounding context without introducing a new endpoint.

- [ ] **Step 6: Run the focused tests and typecheck.**

Run: `pnpm test -- tests/syllabus/learning-design-generator.test.ts && pnpm typecheck`

Expected: PASS with exactly one provider call in the direct Contract adapter tests and stable failure reasons for invalid JSON/schema/provider errors.

- [ ] **Step 7: Commit the Contract generator seam.**

```powershell
git add apps/learning-studio/src/modules/syllabus/grounding.ts apps/learning-studio/src/modules/syllabus/learning-design-generator.ts apps/learning-studio/src/modules/syllabus/ai-learning-design-generator.ts apps/learning-studio/tests/syllabus/learning-design-generator.test.ts apps/learning-studio/src/shared/syllabus-contracts.ts apps/learning-studio/src/modules/syllabus/syllabus-schema.ts
git commit -m "feat: add grounded learning design generation"
```

## Task 3: 将 Contract 接入大纲生成与 HTTP 输入

**Files:**

- Modify: `apps/learning-studio/src/modules/syllabus/outline-generator.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/ai-outline-generator.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/outline-provider.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-routes.ts`
- Modify: `apps/learning-studio/tests/syllabus/outline-generator.test.ts`
- Modify: `apps/learning-studio/tests/syllabus/syllabus-service.test.ts`
- Modify: `apps/learning-studio/tests/syllabus/syllabus-routes.test.ts`
- Modify: `apps/learning-studio/tests/web/syllabus-client.test.ts`

**Interfaces:**

- `OutlineGenerateInput` gains `references?: UserReference[]`.
- `generateOutlineBodySchema` accepts `references` with the same four-source/per-source/total limits before the service call.
- `SyllabusService.generateOutline(input)` and `SyllabusService.runGenerator(input)` forward references without altering idempotency hashing semantics; the request hash must include the bounded normalized references.
- `AiOutlineGenerator` constructs/receives one `LearningDesignGenerator` backed by the same `AIGateway`, performs Contract generation first, and passes the returned Contract to the outline call.

- [ ] **Step 1: Write failing tests for two-stage success, stage ordering, fine-tune context, and route validation.**

```ts
it("uses the same gateway for Contract then Outline and passes the Contract into the second prompt", async () => {
  const gateway = new RecordingGateway([CONTRACT_JSON, OUTLINE_JSON]);
  const generator = new AiOutlineGenerator(gateway);

  const draft = await generator.generate({
    userBrief: "系统复习一个认证考试",
    references: [{ label: "outline", content: "official topics" }],
    base: null
  });

  expect(draft.teachingNorms.learningDesign.courseMode).toBe("exam-prep");
  expect(gateway.calls).toHaveLength(2);
  expect(gateway.calls[1].user).toContain('"courseMode": "exam-prep"');
  expect(gateway.calls[1].user).toContain("<<<USER_REFERENCE label=outline>>>");
});

it("rejects more than four references at the HTTP boundary", async () => {
  const response = await app.inject({
    method: "POST",
    url: "/api/authoring/syllabus/generate",
    headers: { "idempotency-key": "ref-limit" },
    payload: { userBrief: "学习主题", references: Array.from({ length: 5 }, (_, i) => ({ label: `r-${i}`, content: "x" })) }
  });

  expect(response.statusCode).toBe(400);
});
```

- [ ] **Step 2: Run the focused tests and verify they fail.**

Run: `pnpm test -- tests/syllabus/outline-generator.test.ts tests/syllabus/syllabus-service.test.ts tests/syllabus/syllabus-routes.test.ts`

Expected: FAIL because the route does not accept references and the current AI generator performs only one provider call.

- [ ] **Step 3: Extend the outline input and request Schema.**

Add optional bounded references to the shared input and route body. Normalize reference whitespace before hashing so an idempotency replay with the same normalized request returns the same draft; a different brief or reference payload with the same key remains `IDEMPOTENCY_KEY_REUSED`.

- [ ] **Step 4: Refactor `AiOutlineGenerator` into the two-stage flow.**

On initial generation, call `LearningDesignGenerator.generate` and stop immediately if it throws. On fine-tune, pass the current Contract and feedback through the same first stage so a user request such as “把负载改小” can change the Contract. The second prompt receives the complete brief, bounded grounding, Contract, and existing full outline when present.

- [ ] **Step 5: Remove the old hard-coded `DEFAULT_NORMS` language assumptions from the real generation path.**

The AI outline prompt must not contain max vocabulary, max grammar, code-block, or small-experiment requirements. It may require JSON shape, user intent preservation, Contract adherence, stable blueprint IDs, and the existing boundary/copyright rules.

- [ ] **Step 6: Keep Fake mode explicit and update its fixture Contract.**

`FakeOutlineGenerator` returns a generic Contract with no vocabulary/grammar load rules. It remains test/development-only and is never selected when a real provider is unavailable. Existing tests that only need a deterministic outline should assert Contract presence rather than a language-specific default.

- [ ] **Step 7: Run syllabus tests and typecheck.**

Run: `pnpm test -- tests/syllabus && pnpm typecheck`

Expected: PASS; missing real provider still maps to `AI_UNAVAILABLE`, and Contract-stage failure makes zero outline-stage calls.

- [ ] **Step 8: Commit the two-stage outline integration.**

```powershell
git add apps/learning-studio/src/modules/syllabus apps/learning-studio/tests/syllabus apps/learning-studio/tests/web/syllabus-client.test.ts
git commit -m "feat: generate outlines from learning design contracts"
```

## Task 4: 让 Version 生成消费 Contract 并移除全局模板污染

**Files:**

- Modify: `apps/learning-studio/src/modules/generation/version-generator.ts`
- Modify: `apps/learning-studio/src/modules/generation/oneshot-version-generator.ts`
- Modify: `apps/learning-studio/src/modules/generation/generation-service.ts`
- Modify: `apps/learning-studio/tests/generation/version-generator.test.ts`
- Modify: `apps/learning-studio/tests/generation/generation-service.test.ts`
- Modify: `apps/learning-studio/tests/acceptance/slice-sb.test.ts`

**Interfaces:**

- `VersionGenerationContext` gains `learningDesign: LearningDesignContract`; it is sourced from normalized `revision.content.teachingNorms.learningDesign`.
- `OneShotVersionGenerator` prompt receives the Contract and must only emit blocks justified by `contentPolicy` and the blueprint.
- `FakeVersionGenerator` uses `requiredSections` and declared load rules; it must not unconditionally emit `vocabulary-grid` or `grammar-pattern`.

- [ ] **Step 1: Write the failing regression tests.**

```ts
it("does not create language or code blocks when the Contract does not request them", async () => {
  const context = makeContext({
    learningDesign: makeContract({
      courseMode: "exam-prep",
      contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: ["代码块", "词汇", "语法"], loadRules: [] }
    }),
    teachingNorms: makeTeachingNormsFromContract(/* same contract */)
  });

  const generated = await new FakeVersionGenerator().generate(context);
  const serialized = JSON.stringify(generated.content);
  expect(serialized).not.toContain("vocabulary-grid");
  expect(serialized).not.toContain("grammar-pattern");
  expect(serialized).not.toContain("type\":\"code");
});

it("passes normalized legacy Contract into the version strategy", async () => {
  const calls: VersionGenerationContext[] = [];
  // inject the existing capturing strategy into GenerationService
  await generateVersionThroughServiceWithLegacyRevision(calls);
  expect(calls[0].learningDesign.contentPolicy.loadRules).toEqual(expect.arrayContaining([
    expect.objectContaining({ metric: "vocabulary-entry-count", maximum: 2 })
  ]));
});
```

- [ ] **Step 2: Run the focused generation tests and verify they fail.**

Run: `pnpm test -- tests/generation/version-generator.test.ts tests/generation/generation-service.test.ts tests/acceptance/slice-sb.test.ts`

Expected: FAIL because `VersionGenerationContext` has no Contract and the Fake/OneShot prompt still hard-codes language/programming actions.

- [ ] **Step 3: Add the Contract to the context and service assembly.**

In `GenerationService.requireCurrentRevision`, use the normalized revision content. At the generation call site pass both `teachingNorms` and `learningDesign`; pass the same Contract into `runQualityGate`.

- [ ] **Step 4: Rewrite the OneShot prompt around generic evidence.**

Replace the fixed rules with: select activity structure from Contract, explain any chosen content block, make questions match the assessment format, and produce the expected evidence for the current progression stage. Do not name code, vocabulary, grammar, or experiment blocks unless the Contract contains them.

- [ ] **Step 5: Make the Fake generator Contract-driven.**

Keep deterministic placeholder content for tests, but build headings from `requiredSections`, create load-specific blocks only for explicit `loadRules`, and include at least one question for the Contract assessment format. Update acceptance fixtures to provide canonical Contracts.

- [ ] **Step 6: Run generation tests, typecheck, and build.**

Run: `pnpm test -- tests/generation tests/acceptance/slice-sb.test.ts && pnpm typecheck && pnpm build`

Expected: PASS; no generated fake/real prompt carries the old language template when the Contract excludes it.

- [ ] **Step 7: Commit the Version context change.**

```powershell
git add apps/learning-studio/src/modules/generation apps/learning-studio/tests/generation apps/learning-studio/tests/acceptance/slice-sb.test.ts
git commit -m "feat: drive version generation from learning contracts"
```

## Task 5: 实现 Contract 与 Version 的确定性质量门

**Files:**

- Create: `apps/learning-studio/src/modules/syllabus/learning-design-quality-gate.ts`
- Create: `apps/learning-studio/tests/generation/learning-design-quality-gate.test.ts`
- Modify: `apps/learning-studio/src/modules/generation/quality-gate.ts`
- Modify: `apps/learning-studio/tests/generation/quality-gate.test.ts`
- Modify: `apps/learning-studio/tests/generation/version-generator.test.ts`

**Interfaces:**

- `runLearningDesignQualityGate(input: { learningDesign: LearningDesignContract; teachingNorms: TeachingNorms; blueprints: VersionBlueprint[] }): LearningDesignQualityGateResult`.
- `LearningDesignQualityGateResult = { ok: true; issues: [] } | { ok: false; issues: string[] }`.
- `QualityGateInput` gains `learningDesign`; `runQualityGate` invokes the Contract gate before content checks and returns deterministic `QUALITY_GATE_FAILED` issues.
- `LearningDesignReviewer` is declared as an interface only; no implementation or real provider call is part of this task.

- [ ] **Step 1: Write failing positive and negative Contract gate tests.**

```ts
it("accepts a coherent generic Contract", () => {
  expect(runLearningDesignQualityGate({
    learningDesign: makeContract(),
    teachingNorms: makeTeachingNormsFromContract(),
    blueprints: [makeBlueprint({ learningGoal: "能分析案例并解释判断依据" })]
  })).toEqual({ ok: true, issues: [] });
});

it("rejects a Contract with conflicting required and excluded sections", () => {
  const result = runLearningDesignQualityGate({
    learningDesign: makeContract({
      contentPolicy: { requiredSections: ["案例题组"], optionalSections: [], excludedSections: ["案例题组"], loadRules: [] }
    }),
    teachingNorms: makeTeachingNormsFromContract(),
    blueprints: [makeBlueprint()]
  });

  expect(result.ok).toBe(false);
  expect(result.issues).toContain("contentPolicy.requiredSections 与 excludedSections 冲突：案例题组");
});
```

- [ ] **Step 2: Run the quality-gate tests and verify they fail.**

Run: `pnpm test -- tests/generation/learning-design-quality-gate.test.ts tests/generation/quality-gate.test.ts`

Expected: FAIL because the Contract gate and Contract-aware input do not exist.

- [ ] **Step 3: Implement deterministic Contract checks.**

Check non-empty competency fields, at least one competency verb, complete progression evidence, non-empty learning unit/assessment/policy fields, required/excluded conflicts, and blueprint goal/scope presence. Do not inspect subject names or use a course-specific vocabulary list.

- [ ] **Step 4: Replace unconditional vocabulary/grammar checks with declared load-rule checks.**

Implement generic counters for the declared metrics `vocabulary-entry-count`, `grammar-pattern-count`, `content-block-count`, and `question-count`. If a metric is absent, do not apply a default limit. Preserve legacy behavior because normalization always declares the two legacy metrics with the old maxima.

- [ ] **Step 5: Add excluded-section and assessment relationship checks.**

Reject exact excluded-section text or block-type matches in the snapshot. Check only the assessment relationships explicitly represented by the Contract; do not infer CFA, language, or code semantics.

- [ ] **Step 6: Add the reviewer seam without invoking it.**

Declare `LearningDesignReviewer.review(input): Promise<{ pass: boolean; issues: string[]; suggestions: string[] }>` in a dedicated type location. Keep the generation service’s reviewer dependency `null` by default and expose a diagnostic flag/result field that says `deterministic-only` rather than claiming semantic review.

- [ ] **Step 7: Run focused and full generation tests.**

Run: `pnpm test -- tests/generation/learning-design-quality-gate.test.ts tests/generation/quality-gate.test.ts tests/generation/version-generator.test.ts tests/generation/generation-service.test.ts`

Expected: PASS, including the old `maxNewVocabulary`/`maxGrammarPoints` behavior through normalized load rules.

- [ ] **Step 8: Commit the deterministic gates.**

```powershell
git add apps/learning-studio/src/modules/syllabus/learning-design-quality-gate.ts apps/learning-studio/src/modules/generation/quality-gate.ts apps/learning-studio/tests/generation/learning-design-quality-gate.test.ts apps/learning-studio/tests/generation/quality-gate.test.ts apps/learning-studio/tests/generation/version-generator.test.ts
git commit -m "feat: validate learning design contracts deterministically"
```

## Task 6: 旧 rev-N → Version 生成上下文的端到端回归与 DTO 兼容

**Files:**

- Create: `apps/learning-studio/tests/generation/legacy-teaching-norms.e2e.test.ts`
- Modify: `apps/learning-studio/tests/generation/generation-service.test.ts`
- Modify: `apps/learning-studio/tests/syllabus/syllabus-service.test.ts`
- Modify: `apps/learning-studio/tests/syllabus/syllabus-recovery.test.ts`
- Modify: `apps/learning-studio/tests/web/syllabus-client.test.ts`
- Modify: `apps/learning-studio/tests/web/syllabus-course-page.test.tsx`
- Modify: `apps/learning-studio/src/modules/generation/generation-service.ts`

**Interfaces:**

- An old rev-N content file with no `learningDesign` must be readable through `SyllabusStore.readRevision`.
- The same revision passed to `GenerationService` must yield `VersionGenerationContext.learningDesign` with equivalent vocabulary/grammar load rules.
- Existing overview/current/draft DTOs continue to serialize `teachingNorms`; the new nested field is present but does not require a new endpoint or UI component.

- [ ] **Step 1: Write the failing end-to-end fixture test.**

Create a temporary course directory containing a valid old-style `rev-1/content.json` and matching manifest/current pointer. Then inject a capturing `VersionGenerationStrategy` and assert:

```ts
expect(captured[0].learningDesign.contentPolicy.loadRules).toEqual([
  expect.objectContaining({ metric: "vocabulary-entry-count", maximum: 2 }),
  expect.objectContaining({ metric: "grammar-pattern-count", maximum: 1 })
]);
```

Also assert an overview DTO returns `current.content.teachingNorms.learningDesign` after reading the old package.

- [ ] **Step 2: Run the new E2E test and verify it fails.**

Run: `pnpm test -- tests/generation/legacy-teaching-norms.e2e.test.ts tests/generation/generation-service.test.ts`

Expected: FAIL because the old rev-N parser currently rejects missing `learningDesign` or the Version context lacks the normalized field.

- [ ] **Step 3: Wire normalization at every read boundary used by generation and overview.**

Do not normalize only inside the HTTP route. `SyllabusStore.readDraft`, `readRevision`, `SyllabusService.buildOverview`, and `GenerationService.requireCurrentRevision` must all receive the canonical in-memory shape from the same parser.

- [ ] **Step 4: Update DTO fixtures without adding UI behavior.**

Add the Contract to shared test fixtures and assert existing DTO fields remain present. Do not add a Contract panel, route, or new client request; the nested field is already returned as part of teaching norms.

- [ ] **Step 5: Run all syllabus, generation, and web contract tests.**

Run: `pnpm test -- tests/syllabus tests/generation tests/web/syllabus-client.test.ts tests/web/syllabus-course-page.test.tsx`

Expected: PASS; current UI WIP files remain untouched except tests that directly require the updated shared fixture shape.

- [ ] **Step 6: Commit the compatibility regression coverage.**

```powershell
git add apps/learning-studio/tests/generation/legacy-teaching-norms.e2e.test.ts apps/learning-studio/tests/generation/generation-service.test.ts apps/learning-studio/tests/syllabus apps/learning-studio/tests/web/syllabus-client.test.ts apps/learning-studio/tests/web/syllabus-course-page.test.tsx apps/learning-studio/src/modules/generation/generation-service.ts
git commit -m "test: cover legacy teaching norms through version generation"
```

## Task 7: 更新 B-1、运行说明与设计审批记录

**Files:**

- Modify: `docs/superpowers/backlog.md`
- Modify: `apps/learning-studio/README.md`
- Modify: `docs/superpowers/specs/2026-09-14-generic-learning-design-contract-design.md`

**Interfaces:**

- B-1 第二层的“课程画像级 teachingNorms 默认模板”标记为由本规范取代并撤销，不再作为独立排期项。
- B-1 的“用户补充资料注入”改为引用本规范的 bounded grounding 实现；联网检索第三层继续保持驳回状态。
- README 明确：初次大纲生成按两次 AI provider 请求计量，共享 RPM/并发预算；Contract 阶段失败不调用大纲阶段；参考资料最多 4 条、每条 4,000 字符、总 prompt 资料 12,000 字符，并使用显式分隔标记。
- 设计规范状态更新为“设计审批通过（2026-09-14）”，附上三项裁定和四个实施条件的摘要。

- [ ] **Step 1: Write the documentation assertions as text checks.**

Add a small documentation test or deterministic CI check that reads the files and asserts:

```ts
expect(backlog).toContain("2026-09-14-generic-learning-design-contract-design.md");
expect(backlog).toContain("课程画像级 teachingNorms 默认模板");
expect(readme).toContain("两次 AI provider 请求");
expect(spec).toContain("设计审批通过（2026-09-14）");
```

Place it in `apps/learning-studio/tests/shared/generic-learning-design-docs.test.ts` and keep it read-only.

- [ ] **Step 2: Run the documentation check and verify it fails before editing the docs.**

Run: `pnpm test -- tests/shared/generic-learning-design-docs.test.ts`

Expected: FAIL because the B-1 cross-reference, RPM note, and approval record are not yet present.

- [ ] **Step 3: Update B-1 without reintroducing the revoked template route.**

Keep the original rationale and the rejected联网检索 layer. Replace the second-layer default-template bullet with a direct reference to this Contract spec, stating that course-mode defaults are AI-derived rather than service-configured.

- [ ] **Step 4: Update README and spec approval record.**

Document operational behavior and the exact grounding caps. Keep `LearningDesignReviewer` described as an unconfigured seam, not as an active check.

- [ ] **Step 5: Run docs check, full test suite, typecheck, and build.**

Run:

```powershell
pnpm test
pnpm typecheck
pnpm build
```

Expected: all commands exit 0; the existing three UI WIP files remain present and their unrelated changes are preserved.

- [ ] **Step 6: Commit the documentation and final regression set.**

```powershell
git add docs/superpowers/backlog.md docs/superpowers/specs/2026-09-14-generic-learning-design-contract-design.md apps/learning-studio/README.md apps/learning-studio/tests/shared/generic-learning-design-docs.test.ts
git commit -m "docs: align B-1 with generic learning design contract"
```

## Verification Gates

1. **Contract gate:** canonical and legacy teaching norms both parse; legacy conversion is pure, tested, and does not write historical files.
2. **Stage gate:** Contract request failure produces the existing controlled AI failure and results in zero outline-stage calls.
3. **Grounding gate:** references are bounded, separated, included in request hashing, and never sent as unmarked prompt text.
4. **Template gate:** a generic exam-prep Contract does not acquire vocabulary/grammar/code blocks from defaults; explicit language/programming Contracts can still request their own blocks.
5. **Quality gate:** required/excluded sections and declared load rules are checked deterministically; undeclared load dimensions are not silently constrained.
6. **Legacy E2E gate:** old rev-N → normalized Contract → VersionGenerationContext → quality gate preserves old load-limit behavior.
7. **Fail-closed gate:** missing provider, invalid Contract JSON, invalid outline JSON, and quality failure never select Fake mode.
8. **Repository gate:** `pnpm test`, `pnpm typecheck`, and `pnpm build` pass without touching the unrelated current UI WIP.

## Execution Handoff

This plan is intentionally split into independent TDD slices. After plan approval, execute one task at a time with a review checkpoint after Tasks 1, 3, 5, and 7. Do not begin implementation from this document until the user selects an execution mode.
