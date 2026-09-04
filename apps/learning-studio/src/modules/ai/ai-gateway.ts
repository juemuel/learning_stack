import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

export interface AIGatewayRequest {
  system: string;
  user: string;
}

export interface AIGatewayConfig {
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs?: number;
}

export type AIGatewayFailureReason = "UNCONFIGURED" | "BLOCKED_ENDPOINT" | "REQUEST_FAILED" | "INVALID_RESPONSE";

/** 网关统一失败类型：服务层按 reason 映射 503 AI_UNAVAILABLE，绝不静默回落。 */
export class AIGatewayError extends Error {
  constructor(
    readonly reason: AIGatewayFailureReason,
    message: string,
    readonly cause?: unknown
  ) {
    super(message);
    this.name = "AIGatewayError";
  }
}

export interface AIGateway {
  /** 单轮文本补全（提示词约定模型返回 JSON 字符串）。网络/解析失败统一抛 AIGatewayError。 */
  complete(request: AIGatewayRequest): Promise<string>;
}

// ---- SSRF 守卫：仅 http/https；请求前校验 host，拒绝环回/私有/链路本地/保留/组播 ----

const BLOCKED_V4_SUBNETS = [
  "0.0.0.0/8", // 保留（"本网络"）
  "10.0.0.0/8", // 私有
  "127.0.0.0/8", // 环回
  "169.254.0.0/16", // 链路本地
  "172.16.0.0/12", // 私有
  "192.168.0.0/16", // 私有
  "224.0.0.0/3" // 组播 + 保留
];

const BLOCKED_V6_SUBNETS = [
  "::/128", // 未指定
  "::1/128", // 环回
  "fc00::/7", // 私有（ULA）
  "fe80::/10", // 链路本地
  "ff00::/8" // 组播
];

function buildBlockList(subnets: string[], family: "ipv4" | "ipv6"): BlockList {
  const list = new BlockList();
  for (const subnet of subnets) {
    const [address, bits] = subnet.split("/");
    list.addSubnet(address, Number(bits), family);
  }
  return list;
}

const V4_BLOCKED = buildBlockList(BLOCKED_V4_SUBNETS, "ipv4");
const V6_BLOCKED = buildBlockList(BLOCKED_V6_SUBNETS, "ipv6");

/** 地址是否落在禁止范围（含 IPv4-mapped IPv6）；非 IP 输入一律视为禁止。 */
export function isBlockedAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  const v4Mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(normalized);
  if (v4Mapped) return V4_BLOCKED.check(v4Mapped[1], "ipv4");
  const family = isIP(normalized);
  if (family === 4) return V4_BLOCKED.check(normalized, "ipv4");
  if (family === 6) return V6_BLOCKED.check(normalized, "ipv6"); // Node 24 需显式 family，否则 IPv6 匹配不稳定
  return true;
}

export type LookupHost = (hostname: string) => Promise<string[]>;

export const dnsLookupHost: LookupHost = async (hostname) => {
  const results = await lookup(hostname, { all: true });
  return results.map((result) => result.address);
};

/** 校验服务端外呼 URL：仅 http/https，host 解析出的每个地址都必须是公网地址。 */
export async function assertPublicEndpoint(rawUrl: string, lookupHost: LookupHost = dnsLookupHost): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint 不是合法 URL：${rawUrl}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint 仅允许 http/https：${url.protocol}`);
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  if (isIP(hostname) !== 0) {
    addresses = [hostname];
  } else {
    try {
      addresses = await lookupHost(hostname);
    } catch {
      throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint host 解析失败：${hostname}`);
    }
  }
  if (addresses.length === 0) {
    throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint host 无解析结果：${hostname}`);
  }
  for (const address of addresses) {
    if (isBlockedAddress(address)) {
      throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint 指向禁止访问的地址（${address}）：仅允许公网 http/https`);
    }
  }
  return url;
}

// ---- env 配置解析 ----

export function aiGatewayConfigFromEnv(env: Record<string, string | undefined>): AIGatewayConfig | null {
  const baseUrl = env.AI_GATEWAY_BASE_URL?.trim();
  const model = env.AI_GATEWAY_MODEL?.trim();
  if (!baseUrl || !model) return null;
  return {
    baseUrl,
    apiKey: env.AI_GATEWAY_API_KEY?.trim() || undefined,
    model,
    timeoutMs: Number(env.AI_GATEWAY_TIMEOUT_MS) || 30_000
  };
}

// ---- OpenAI 兼容 HTTP 网关 ----

export interface HttpAIGatewayDeps {
  /** 依赖注入：测试注入 stub（离线、不触网）。 */
  lookupHost?: LookupHost;
  fetchImpl?: typeof fetch;
}

export class HttpAIGateway implements AIGateway {
  private readonly lookupHost: LookupHost;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: AIGatewayConfig, deps: HttpAIGatewayDeps = {}) {
    this.lookupHost = deps.lookupHost ?? dnsLookupHost;
    this.fetchImpl = deps.fetchImpl ?? fetch;
  }

  async complete(request: AIGatewayRequest): Promise<string> {
    const url = await assertPublicEndpoint(this.config.baseUrl, this.lookupHost);
    const endpoint = `${url.origin}${url.pathname.replace(/\/$/, "")}/chat/completions`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 30_000);
    let response: Response;
    try {
      response = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {})
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user }
          ]
        }),
        signal: controller.signal
      });
    } catch (cause) {
      throw new AIGatewayError("REQUEST_FAILED", `AI 请求失败：${cause instanceof Error ? cause.message : String(cause)}`, cause);
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) {
      throw new AIGatewayError("REQUEST_FAILED", `AI 服务返回 HTTP ${response.status}`);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch (cause) {
      throw new AIGatewayError("INVALID_RESPONSE", "AI 服务返回非 JSON 响应", cause);
    }
    const content = (payload as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.trim() === "") {
      throw new AIGatewayError("INVALID_RESPONSE", "AI 服务返回缺少 choices[0].message.content");
    }
    return content;
  }
}
