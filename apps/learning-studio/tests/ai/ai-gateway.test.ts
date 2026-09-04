import { describe, expect, it, vi } from "vitest";
import {
  AIGatewayError,
  HttpAIGateway,
  aiGatewayConfigFromEnv,
  assertPublicEndpoint,
  isBlockedAddress
} from "../../src/modules/ai/ai-gateway.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("isBlockedAddress", () => {
  it("环回/私有/链路本地/保留/组播被拒；公网地址放行", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.1.1", "0.0.0.1", "224.0.0.1", "255.255.255.255"]) {
      expect(isBlockedAddress(address)).toBe(true);
    }
    for (const address of ["::1", "fc00::1", "fd12::1", "fe80::1", "ff0e::1", "::"]) {
      expect(isBlockedAddress(address)).toBe(true);
    }
    // IPv4-mapped IPv6 同样被拒
    expect(isBlockedAddress("::ffff:10.0.0.1")).toBe(true);
    expect(isBlockedAddress("[::ffff:127.0.0.1]")).toBe(true);
    // 公网
    expect(isBlockedAddress("93.184.216.34")).toBe(false);
    expect(isBlockedAddress("2606:4700::1111")).toBe(false);
    // 非 IP 一律视为不通过
    expect(isBlockedAddress("not-an-ip")).toBe(true);
  });
});

describe("assertPublicEndpoint", () => {
  const lookup = async (hostname: string) => {
    if (hostname === "private.example.com") return ["10.0.0.7"];
    if (hostname === "mixed.example.com") return ["93.184.216.34", "192.168.0.2"];
    if (hostname === "public.example.com") return ["93.184.216.34"];
    throw new Error("ENOTFOUND");
  };

  it("仅允许 http/https", async () => {
    await expect(assertPublicEndpoint("ftp://public.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("file:///etc/passwd", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
  });

  it("localhost/环回/私有/解析失败被拒", async () => {
    await expect(assertPublicEndpoint("http://localhost:4310/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("http://127.0.0.1:4310/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("https://private.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("https://mixed.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("https://no-such.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
  });

  it("公网 host 通过并返回 URL", async () => {
    const url = await assertPublicEndpoint("https://public.example.com/v1", lookup);
    expect(url.href).toBe("https://public.example.com/v1");
  });
});

describe("aiGatewayConfigFromEnv", () => {
  it("缺 baseUrl 或 model → null；齐备 → config", () => {
    expect(aiGatewayConfigFromEnv({})).toBeNull();
    expect(aiGatewayConfigFromEnv({ AI_GATEWAY_BASE_URL: "https://public.example.com/v1" })).toBeNull();
    expect(aiGatewayConfigFromEnv({ AI_GATEWAY_MODEL: "gpt-x" })).toBeNull();
    expect(aiGatewayConfigFromEnv({
      AI_GATEWAY_BASE_URL: " https://public.example.com/v1 ",
      AI_GATEWAY_MODEL: " gpt-x ",
      AI_GATEWAY_API_KEY: " sk-1 "
    })).toEqual({
      baseUrl: "https://public.example.com/v1",
      apiKey: "sk-1",
      model: "gpt-x",
      timeoutMs: 30000
    });
  });
});

describe("HttpAIGateway.complete", () => {
  const config = { baseUrl: "https://public.example.com/v1", model: "gpt-x", apiKey: "sk-1" };
  const lookup = async () => ["93.184.216.34"];

  it("发 OpenAI 兼容请求并返回 content 字符串", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "{\"title\":\"日语入门\"}" } }] }));
    const gateway = new HttpAIGateway(config, { lookupHost: lookup, fetchImpl: fetchImpl as unknown as typeof fetch });
    const content = await gateway.complete({ system: "sys", user: "usr" });
    expect(content).toBe("{\"title\":\"日语入门\"}");

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://public.example.com/v1/chat/completions");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-1");
    const body = JSON.parse(String(init.body)) as { model: string; messages: Array<{ role: string; content: string }> };
    expect(body.model).toBe("gpt-x");
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "usr" }
    ]);
  });

  it("非 2xx → REQUEST_FAILED；缺 content → INVALID_RESPONSE；网络错误 → REQUEST_FAILED", async () => {
    const fail = new HttpAIGateway(config, { lookupHost: lookup, fetchImpl: vi.fn(async () => jsonResponse({ error: {} }, 503)) as unknown as typeof fetch });
    await expect(fail.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "REQUEST_FAILED" });

    const noContent = new HttpAIGateway(config, { lookupHost: lookup, fetchImpl: vi.fn(async () => jsonResponse({ choices: [] })) as unknown as typeof fetch });
    await expect(noContent.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const netFail = new HttpAIGateway(config, { lookupHost: lookup, fetchImpl: vi.fn(async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch });
    await expect(netFail.complete({ system: "s", user: "u" })).rejects.toBeInstanceOf(AIGatewayError);
  });

  it("SSRF：endpoint 解析到私有地址 → BLOCKED_ENDPOINT 且不发请求", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}));
    const gateway = new HttpAIGateway(
      { baseUrl: "https://private.example.com/v1", model: "gpt-x" },
      { lookupHost: async () => ["10.0.0.7"], fetchImpl: fetchImpl as unknown as typeof fetch }
    );
    await expect(gateway.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
