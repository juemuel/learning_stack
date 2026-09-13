import { HttpAIGateway, aiGatewayConfigFromEnv } from "../ai/ai-gateway.js";
import { AiLearningDesignGenerator } from "./ai-learning-design-generator.js";
import { AiOutlineGenerator } from "./ai-outline-generator.js";
import { FakeOutlineGenerator } from "./outline-generator.js";
import type { OutlineGenerator } from "./outline-generator.js";

/**
 * 运行装配（架构决定 #7，v2 修订）：
 * - `LEARNING_STUDIO_OUTLINE_GENERATOR=fake` → FakeOutlineGenerator（显式开发模式）；
 * - `LEARNING_STUDIO_AI_BASE_URL` + `LEARNING_STUDIO_AI_MODEL` 已配置 → AiOutlineGenerator(HttpAIGateway)；
 * - 两者皆无 → **null**：服务层对 generate/fineTune 返回 503 AI_UNAVAILABLE，
 *   绝不静默回落固定模板。
 */
export function createOutlineGeneratorFromEnv(env: Record<string, string | undefined>): OutlineGenerator | null {
  if (env.LEARNING_STUDIO_OUTLINE_GENERATOR?.trim() === "fake") return new FakeOutlineGenerator();
  const gatewayConfig = aiGatewayConfigFromEnv(env);
  if (gatewayConfig === null) return null;
  // 两阶段共享同一 AIGateway（spec 2026-09-14 §6.1）
  const gateway = new HttpAIGateway(gatewayConfig);
  return new AiOutlineGenerator(gateway, new AiLearningDesignGenerator(gateway));
}
