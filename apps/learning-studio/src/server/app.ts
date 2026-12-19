import { WorkbenchLibraryService } from "../modules/prompts/workbench-library-service.js";
import { registerWorkbenchLibraryRoutes } from "../modules/prompts/workbench-library-routes.js";
import { PromptWorkbenchService } from "../modules/prompts/prompt-workbench-service.js";
import { PromptFlowService } from "../modules/prompts/prompt-flow-service.js";
import { registerPromptFlowRoutes } from "../modules/prompts/prompt-flow-routes.js";
import { registerPromptRoutes } from "../modules/prompts/prompt-routes.js";
import { HttpAIGateway, aiGatewayConfigFromEnv, type AIGateway } from "../modules/ai/ai-gateway.js";
import { recoverAdaptiveRuntime } from "../modules/adaptive/adaptive-recovery.js";
import { ReviewSourceResolver } from "../modules/review/source-resolver.js";
import { AdaptiveLearningService } from "../modules/adaptive/adaptive-learning-service.js";
import { AdaptiveStore } from "../modules/adaptive/adaptive-store.js";
import { AdaptiveGenerationService } from "../modules/adaptive/adaptive-generation-service.js";
import { createAdaptiveGeneratorFromEnv } from "../modules/adaptive/ai-adaptive-generator.js";
import type { AdaptiveGenerationStrategy } from "../modules/adaptive/adaptive-generator.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { registerCatalogRoutes } from "../modules/catalog/catalog-routes.js";
import { registerLegacyRoutes } from "../modules/legacy/legacy-routes.js";
import { CourseRegistry } from "../modules/registry/course-registry.js";
import { WorkbenchCandidateService } from '../modules/prompts/workbench-candidate-service.js';
import { registerWorkbenchCandidateRoutes } from '../modules/prompts/workbench-candidate-routes.js';
import { registerPublishedLearningRoutes } from "../modules/registry/published-learning-routes.js";
import { AuthoringService } from "../modules/authoring/authoring-service.js";
import { registerAuthoringRoutes } from "../modules/authoring/authoring-routes.js";
import { CourseLock } from "../modules/authoring/course-lock.js";
import { DraftStore } from "../modules/authoring/draft-store.js";
import { EventLog } from "../modules/authoring/event-log.js";
import { PublishedStore } from "../modules/authoring/published-store.js";
import { ContractStore } from "../modules/syllabus/contract-store.js";
import { createContractGeneratorFromEnv } from "../modules/syllabus/outline-provider.js";
import type { ContractGenerator } from "../modules/syllabus/contract-generator.js";
import { createOutlineGeneratorFromEnv } from "../modules/syllabus/outline-provider.js";
import type { OutlineGenerator } from "../modules/syllabus/outline-generator.js";
import { registerSyllabusRoutes } from "../modules/syllabus/syllabus-routes.js";
import { SyllabusService } from "../modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../modules/syllabus/syllabus-store.js";
import { GenerationService } from "../modules/generation/generation-service.js";
import { registerGenerationRoutes } from "../modules/generation/generation-routes.js";
import { GenerationJobStore } from "../modules/generation/job-store.js";
import { VersionStore } from "../modules/generation/version-store.js";
import { createVersionGeneratorFromEnv } from "../modules/generation/version-generator-provider.js";
import type { VersionGenerationStrategy } from "../modules/generation/version-generator.js";
import { GenerationBackedPrefetchScheduler } from "../modules/generation/version-prefetch.js";
import { createAnswerJudgeFromEnv, type AnswerJudge } from "../modules/learning/answer-judge.js";
import { LearningService } from "../modules/learning/learning-service.js";
import { registerLearningRoutes } from "../modules/learning/learning-routes.js";
import { LearningStore } from "../modules/learning/learning-store.js";
import { createReviewItemsFromSession } from "../modules/review/item-creation.js";
import { recoverReviewMarkers } from "../modules/review/rebuild.js";
import { ReviewService } from "../modules/review/review-service.js";
import { registerReviewRoutes } from "../modules/review/review-routes.js";
import { LearningHomeService } from "../modules/learning/learning-home-service.js";
import { registerLearningHomeRoutes } from "../modules/learning/learning-home-routes.js";
import { TutorContextResolver } from "../modules/tutor/tutor-context.js";
import { TutorStore } from "../modules/tutor/tutor-store.js";
import { TutorService } from "../modules/tutor/tutor-service.js";
import { registerTutorRoutes } from "../modules/tutor/tutor-routes.js";
import { ReviewStore } from "../modules/review/review-store.js";
import type { CourseCatalog } from "../shared/api-contracts.js";

export interface BuildServerOptions {
  catalog: CourseCatalog;
  /** When set, enables authoring + published-learning routes over this runtime tree. */
  runtimeRoot?: string;
  logger?: boolean;
  webRoot?: string;
  /** 显式注入大纲生成器（测试/开发）；缺省按环境装配（LEARNING_STUDIO_AI_* / LEARNING_STUDIO_OUTLINE_GENERATOR=fake），未配置 → null（AI_UNAVAILABLE）。 */
  outlineGenerator?: OutlineGenerator | null;
  /** 显式注入 Contract 生成器（测试/开发）；缺省按环境装配，未配置 → null（AI_UNAVAILABLE）。 */
  contractGenerator?: ContractGenerator | null;
  /** 显式注入 Version 生成器（测试/开发）；缺省按环境装配（LEARNING_STUDIO_AI_* / LEARNING_STUDIO_VERSION_GENERATOR=fake），未配置 → null（AI_UNAVAILABLE）。 */
  versionGenerator?: VersionGenerationStrategy | null;
  adaptiveGenerator?: AdaptiveGenerationStrategy | null;
  promptTrialGateway?: AIGateway | null;
  promptTrialModel?: string;
  tutorGateway?: AIGateway | null;
  /** 显式注入简答题 AI 判定（测试/开发）；缺省按环境装配；null/未配置 AI → 静默降级 rule 判定（design §6.4，非 503）。 */
  answerJudge?: AnswerJudge | null;
}

export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });
  app.get("/api/health", async () => ({ status: "ok" as const }));

  const registry = options.runtimeRoot ? new CourseRegistry(options.catalog, options.runtimeRoot) : undefined;
  await registerCatalogRoutes(app, { catalog: options.catalog, registry });
  await registerLegacyRoutes(app, { catalog: options.catalog });

  if (options.runtimeRoot) {
    const trialConfig = aiGatewayConfigFromEnv(process.env);
    const trialGateway = options.promptTrialGateway !== undefined ? options.promptTrialGateway : trialConfig === null ? null : new HttpAIGateway(trialConfig);
    const prompts = await PromptWorkbenchService.open({ root: join(options.runtimeRoot,"prompt-config"), trialsRoot: join(options.runtimeRoot,"prompt-workbench","trials"), gateway: trialGateway, model: trialGateway === null ? null : options.promptTrialModel ?? trialConfig?.model ?? null });
    await registerPromptRoutes(app,prompts);
    const flows = await PromptFlowService.open({ root: join(options.runtimeRoot,"prompt-workbench"), gateway: trialGateway, model: trialGateway === null ? null : options.promptTrialModel ?? trialConfig?.model ?? null });
    await registerPromptFlowRoutes(app,flows);
    const published = new PublishedStore(join(options.runtimeRoot, "published"));
    // S-A：AuthoringService 与 SyllabusService 共享同一 EventLog / CourseLock（架构决定 #5），
    // 使未来 S-B 的版本生成与大纲激活在同一把锁上串行化。启动依次跑各自 recovery（各对账自己的 action）。
    const events = new EventLog(join(options.runtimeRoot, "authoring", "events.jsonl"));
    const lock = new CourseLock();
    const authoring = new AuthoringService({
      catalog: options.catalog,
      drafts: new DraftStore(join(options.runtimeRoot, "drafts")),
      published,
      events,
      lock,
      runtimeRoot: options.runtimeRoot
    });
    const syllabusStore = new SyllabusStore(join(options.runtimeRoot, "syllabus"), join(options.runtimeRoot, "versions"));
    // Contract 独立存储与大纲共享同一 syllabus 根（course 目录下 contract/ 子目录）
    const contractStore = new ContractStore(join(options.runtimeRoot, "syllabus"));
    // 部分显式注入原则：显式注入 outlineGenerator（测试/开发）而未注入 contractGenerator 时，
    // 后者取 null 而非环境装配——避免环境里的真实 provider 经 §13.5 shim 劫持旧大纲链路
    // （隐藏网络调用/超时）。生产（全环境装配）与两者都显式注入的场景不受影响。
    const contractGenerator =
      options.contractGenerator !== undefined
        ? options.contractGenerator
        : options.outlineGenerator === undefined
          ? createContractGeneratorFromEnv(process.env,prompts)
          : null;
    const generation = new GenerationService({
      syllabus: syllabusStore,
      contractStore,
      versions: new VersionStore(join(options.runtimeRoot, "versions"), join(options.runtimeRoot, "quarantine")),
      jobs: new GenerationJobStore(join(options.runtimeRoot, "authoring", "jobs.jsonl")),
      events,
      lock,
      // 同 outline：正常运行 = 环境装配；未配置 = null；Fake 仅显式注入（测试/开发）。
      generator: options.versionGenerator !== undefined ? options.versionGenerator : createVersionGeneratorFromEnv(process.env,prompts),
      strategyName: options.versionGenerator === undefined ? "one-shot-v1" : "fake-v1"
    });
    // 2026-09-24 预生成调度器（Task 2 装配遗漏修复）：SyllabusService 激活后 v1 预生成
    // 经此实例调度（persist-then-fail；Task 3 将把同一实例注入 LearningService 的完成后调度）。
    const versionPrefetch = new GenerationBackedPrefetchScheduler(generation);
    const versionStore = new VersionStore(join(options.runtimeRoot, "versions"), join(options.runtimeRoot, "quarantine"));
    const learningStore = new LearningStore(join(options.runtimeRoot, "learning", "sessions"), join(options.runtimeRoot, "learning", "progress"));
    const reviewStore = new ReviewStore(join(options.runtimeRoot, "review"));
    const adaptiveStore = new AdaptiveStore(options.runtimeRoot);
    const injectedLegacySeam = options.outlineGenerator !== undefined || options.contractGenerator !== undefined || options.versionGenerator !== undefined;
    const adaptiveGenerator = options.adaptiveGenerator !== undefined
      ? options.adaptiveGenerator
      : injectedLegacySeam ? null : createAdaptiveGeneratorFromEnv(process.env,prompts);
    const adaptiveGeneration = new AdaptiveGenerationService({
      store: adaptiveStore, syllabus: syllabusStore, contractStore, learning: learningStore, lock,
      generator: adaptiveGenerator, strategyName: options.adaptiveGenerator === undefined ? "adaptive-ai-v1" : "adaptive-injected-v1"
    });
    const syllabus = new SyllabusService({
      store: syllabusStore,
      contractStore,
      // 正常运行 = 环境装配的真实 provider；未配置 = null（503 AI_UNAVAILABLE，不回落模板）。
      // Fake 只能经本参数显式注入（测试/开发）——v2 BLOCKER 1 修订。
      contractGenerator,
      generator: options.outlineGenerator !== undefined ? options.outlineGenerator : createOutlineGeneratorFromEnv(process.env,prompts),
      events,
      lock,
      quarantineRoot: join(options.runtimeRoot, "quarantine"),
      versionPrefetch,
      adaptiveActivation: {
        prepareLocked: identity => adaptiveGeneration.prepareLocked(identity),
        afterCommitted: identity => adaptiveGeneration.afterCommitted(identity)
      }
    });
    const candidates=new WorkbenchCandidateService({runtimeRoot:options.runtimeRoot,flows,lock,catalog:options.catalog});
    await candidates.startupRecovery();
    await registerWorkbenchCandidateRoutes(app,candidates);
    await registerWorkbenchLibraryRoutes(app,new WorkbenchLibraryService({runtimeRoot:options.runtimeRoot,candidates:candidates.store}));
    await authoring.startupRecovery();
    await syllabus.startupRecovery();
    await generation.startupGenerationRecovery();
    // Eager Task 5（design 2026-09-24 §6）：generation 恢复之后、开始监听之前，对已激活但首版本
    // 既无快照也无 Job 的课程补调度一次（已有 Job 含 failed 只保留状态，不自动重试）。
    const compensation = await versionPrefetch.startupCompensation((message) => app.log.warn(message));
    if (compensation.scheduled > 0) app.log.info(`[prefetch] startup compensation scheduled ${compensation.scheduled} first version(s)`);
    // S-D 复习轨：共享存储实例 + 钩子注入（completeVersion 锁内单向派生，与主线解耦）

    const reviewNow = (): Date => new Date();
    const reviewResolver = new ReviewSourceResolver({ versions: versionStore, adaptive: adaptiveStore });
    const adaptiveLearning = new AdaptiveLearningService({ store: adaptiveStore, syllabus: syllabusStore, learning: learningStore, lock, generation: adaptiveGeneration, review: reviewStore, resolver: reviewResolver });
    const learning = new LearningService({
      adaptive: adaptiveLearning,
      syllabus: syllabusStore,
      versions: versionStore,
      learning: learningStore,
      lock,
      // 学习判定 AI：未配置 provider → null → rule 判定（与生成链 503 语义故意不同，design §6.4）
      answerJudge: options.answerJudge !== undefined ? options.answerJudge : createAnswerJudgeFromEnv(process.env,prompts),
      onVersionCompleted: (courseId, session) =>
        createReviewItemsFromSession({ review: reviewStore, versions: versionStore, resolver: reviewResolver, now: reviewNow }, courseId, session),
      // Task 4：版本列表携带逐版本生成状态（scheduler 的状态查询）
      generationStatusFor: (courseId, syllabusRevisionId, blueprintId) =>
        versionPrefetch.generationStatusForVersion(courseId, syllabusRevisionId, blueprintId),
      // Task 3：完成后锁外预生成紧邻下一版（同一调度器实例；reason 仅日志）
      afterVersionCompleted: async (input) => {
        if (input.nextBlueprintId === null) return;
        await versionPrefetch.schedule({
          courseId: input.courseId,
          syllabusRevisionId: input.syllabusRevisionId,
          blueprintId: input.nextBlueprintId,
          reason: "version-completed"
        });
      }
    });
    // 启动恢复（spec §4.1）：generation 恢复之后追加。恢复器本体不带锁；此处按 courseId
    // 逐个进入课程锁，使恢复与实时创建/复习端点在同一把锁上串行化（锁纪律见 item-creation.ts）。
    await recoverAdaptiveRuntime({
      store: adaptiveStore, learning: adaptiveLearning, generation: adaptiveGeneration, lock,
      warn: message => app.log.warn(message),
      recoverReview: () => recoverReviewMarkers(
        { review: reviewStore, versions: versionStore, adaptive: adaptiveStore, resolver: reviewResolver, learning: learningStore, now: reviewNow, warn: message => app.log.warn(message) },
        (courseId, action) => lock.withLock(courseId, action)
      )
    });
    await registerAuthoringRoutes(app, authoring);
    await registerSyllabusRoutes(app, syllabus);
    await registerGenerationRoutes(app, generation);
    await registerLearningRoutes(app, learning, adaptiveLearning, options.catalog);
    await registerTutorRoutes(app, new TutorService({ store: new TutorStore(join(options.runtimeRoot, "tutor", "threads")),
      resolver: new TutorContextResolver(learning, adaptiveLearning), gateway: options.tutorGateway !== undefined ? options.tutorGateway
        : trialConfig === null ? null : new HttpAIGateway(trialConfig) }));
    const review = new ReviewService({ review: reviewStore, versions: versionStore, resolver: reviewResolver, lock, now: reviewNow });
    await registerReviewRoutes(app, review);
    await registerLearningHomeRoutes(app, new LearningHomeService({ syllabus, learning, review, catalog: options.catalog }));
    await registerPublishedLearningRoutes(app, { published });
  }

  if (options.webRoot) {
    const indexHtml = join(options.webRoot, "index.html");
    if (existsSync(indexHtml)) {
      await app.register(fastifyStatic, { root: options.webRoot });
      app.setNotFoundHandler((request, reply) => {
        const url = request.raw.url ?? "/";
        if (url.startsWith("/api/")) {
          return reply.code(404).type("application/json").send({ code: "NOT_FOUND" });
        }
        if (request.method !== "GET" && request.method !== "HEAD") {
          return reply.code(404).type("application/json").send({ code: "NOT_FOUND" });
        }
        // 2026-10-12 修复：SPA 兜底页改为每次请求从磁盘读取（不再启动时缓存进内存）。
        // 旧行为：进程启动时 readFileSync 一次 → 重建 dist 后，SPA 路由仍返回旧 index.html，
        // 引用已被删除的旧哈希资源 → 浏览器报 "module script … text/html" MIME 错误。
        // 同时加 no-store：路由 HTML 不允许浏览器/代理缓存，彻底避免陈旧壳。
        try {
          const shell = readFileSync(indexHtml, "utf8");
          return reply.header("cache-control", "no-store").type("text/html").send(shell);
        } catch {
          return reply.code(404).type("application/json").send({ code: "WEB_SHELL_MISSING" });
        }
      });
    }
  }

  return app;
}
