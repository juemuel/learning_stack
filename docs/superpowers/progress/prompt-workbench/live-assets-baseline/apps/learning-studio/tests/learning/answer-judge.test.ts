import { describe, expect, it, vi } from "vitest";
import { AiAnswerJudge, JUDGE_SYSTEM_PROMPT } from "../../src/modules/learning/answer-judge.js";
import { AIGatewayError, type AIGateway } from "../../src/modules/ai/ai-gateway.js";

function gatewayStub(respond: (request: { system: string; user: string }) => string | Promise<string>): AIGateway & {
  calls: Array<{ system: string; user: string }>;
} {
  const calls: Array<{ system: string; user: string }> = [];
  return {
    calls,
    complete: vi.fn(async (request: { system: string; user: string }) => {
      calls.push(request);
      return respond(request);
    })
  } as unknown as AIGateway & { calls: typeof calls };
}

const INPUT = { prompt: "用自己的话解释现值的概念。", acceptedValues: ["资金的时间价值"], answer: "现在的钱比以后的值钱", languageStyle: "专业、清晰" };

describe("AiAnswerJudge（Task 3：主线简答题 AI 判定）", () => {
  it("合法 JSON → 解析出 verdict/feedback；prompt 携带题面、参考答案、学员原文与语言风格", async () => {
    const gateway = gatewayStub(() => JSON.stringify({ verdict: "correct", feedback: "对——你抓住了时间价值的核心。" }));
    const judge = new AiAnswerJudge(gateway);
    const verdict = await judge.judge(INPUT);
    expect(verdict).toEqual({ verdict: "correct", feedback: "对——你抓住了时间价值的核心。" });
    expect(gateway.calls[0]!.system).toContain(JUDGE_SYSTEM_PROMPT.slice(0, 10));
    expect(gateway.calls[0]!.user).toContain("用自己的话解释现值的概念。");
    expect(gateway.calls[0]!.user).toContain("资金的时间价值");
    expect(gateway.calls[0]!.user).toContain("现在的钱比以后的值钱");
    expect(gateway.calls[0]!.user).toContain("专业、清晰");
  });

  it("verdict 越界 / feedback 超长 / 非对象 → INVALID_RESPONSE 且恰好重试 1 次（共 2 次调用）", async () => {
    const bad = (body: string) => {
      const gateway = gatewayStub(() => body);
      const judge = new AiAnswerJudge(gateway);
      return { gateway, judge };
    };

    const a = bad(JSON.stringify({ verdict: "maybe", feedback: "x" }));
    await expect(a.judge.judge(INPUT)).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });
    expect(a.gateway.calls).toHaveLength(2);

    const b = bad(JSON.stringify({ verdict: "correct", feedback: "x".repeat(2001) }));
    await expect(b.judge.judge(INPUT)).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });
    expect(b.gateway.calls).toHaveLength(2);

    const c = bad("不是 JSON");
    await expect(c.judge.judge(INPUT)).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });
    expect(c.gateway.calls).toHaveLength(2);
  });

  it("REQUEST_FAILED → 立即上抛，无重试（网络失败走服务层降级，不在 judge 内重试）", async () => {
    const gateway = gatewayStub(() => {
      throw new AIGatewayError("REQUEST_FAILED", "连接超时");
    });
    const judge = new AiAnswerJudge(gateway);
    await expect(judge.judge(INPUT)).rejects.toMatchObject({ reason: "REQUEST_FAILED" });
    expect(gateway.calls).toHaveLength(1);
  });

  it("第二次合法 → 首次解析失败后自纠成功", async () => {
    let first = true;
    const gateway = gatewayStub(() => {
      if (first) {
        first = false;
        return "垃圾输出";
      }
      return JSON.stringify({ verdict: "incorrect", feedback: "方向对了，但要点不全。" });
    });
    const judge = new AiAnswerJudge(gateway);
    const verdict = await judge.judge(INPUT);
    expect(verdict.verdict).toBe("incorrect");
    expect(gateway.calls).toHaveLength(2);
  });
});
