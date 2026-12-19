import type { PromptSource } from "../prompts/prompt-bundle.js";
import { HttpAIGateway, aiGatewayConfigFromEnv } from "../ai/ai-gateway.js";
import { OneShotVersionGenerator } from "./oneshot-version-generator.js";
import { FakeVersionGenerator } from "./version-generator.js";
import type { VersionGenerationStrategy } from "./version-generator.js";

/**
 * Version 生成器运行装配（与 S-A outline-provider 同构；设计包裁定 #——绝不静默回落）：
 * - `LEARNING_STUDIO_VERSION_GENERATOR=fake` → FakeVersionGenerator（显式开发模式，确定性离线）；
 * - `LEARNING_STUDIO_AI_BASE_URL` + `LEARNING_STUDIO_AI_MODEL` 已配置 → OneShotVersionGenerator(HttpAIGateway)；
 * - 两者皆无 → **null**：SB-6 Job 层对触发/执行返回受控失败，绝不静默回落固定模板。
 */
export function createVersionGeneratorFromEnv(env: Record<string, string | undefined>, promptSource?: PromptSource): VersionGenerationStrategy | null {
  if (env.LEARNING_STUDIO_VERSION_GENERATOR?.trim() === "fake") return new FakeVersionGenerator();
  const gatewayConfig = aiGatewayConfigFromEnv(env);
  if (gatewayConfig === null) return null;
  return new OneShotVersionGenerator(new HttpAIGateway(gatewayConfig),promptSource);
}
