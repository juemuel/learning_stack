import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { StringDecoder } from "node:string_decoder";
import type { AIStreamProgress } from "../../shared/ai-stream-progress.js";
import { BlockList, isIP } from "node:net";

export interface AIGatewayRequest {
  system: string;
  user: string;
  /** Internal api-key provider option; omitted requests retain the existing default. */
  providerThinking?: boolean;
}

export interface AIGatewayConfig {
  baseUrl: string;
  apiKey?: string;
  /** API key header used by the provider. Defaults to OpenAI's Bearer auth. */
  apiKeyHeader?: "authorization" | "api-key";
  model: string;
  /** Maximum HTTP request duration, also used as the socket inactivity timeout. */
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
  complete(request: AIGatewayRequest, options?: AIGatewayOptions): Promise<string>;
}
export interface AIGatewayOptions {signal?:AbortSignal;onProgress?:(progress:AIStreamProgress)=>void;}

// ---- SSRF 守卫：仅 http/https；请求前校验 host，拒绝环回/私有/链路本地/保留/组播/映射地址 ----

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
  "::ffff:0:0/96", // IPv4-mapped IPv6（含 ::ffff:127.0.0.1 与 ::ffff:7f00:1 两种写法）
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

/** 地址是否落在禁止范围；非 IP 输入一律视为禁止。 */
export function isBlockedAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  const v4Mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(normalized);
  if (v4Mapped) return V6_BLOCKED.check(normalized, "ipv6") || V4_BLOCKED.check(v4Mapped[1], "ipv4"); // 映射形式一律拒（/96 全覆盖）
  const family = isIP(normalized);
  if (family === 4) return V4_BLOCKED.check(normalized, "ipv4");
  if (family === 6) return V6_BLOCKED.check(normalized, "ipv6"); // Node 24 需显式 family，否则 IPv6 匹配不稳定
  return true;
}

/**
 * 是否为「数字字面量形态」的 hostname：每个 label 都只含十六进制字符（含 0x 前缀）。
 * inet_aton 会把 "2130706433"、"0x7f000001"、"127.1"、"0177.0.0.1" 这类写法解析成
 * IPv4 直连——合法 AI endpoint 的域名必有超出十六进制字符集的 label，一律拒绝。
 */
export function looksNumericLiteral(hostname: string): boolean {
  const labels = hostname.toLowerCase().replace(/^\[|\]$/g, "").split(".");
  return labels.length > 0 && labels.every((label) => /^[0-9a-fx]+$/.test(label));
}

export type LookupHost = (hostname: string) => Promise<string[]>;

export const dnsLookupHost: LookupHost = async (hostname) => {
  const results = await lookup(hostname, { all: true });
  return results.map((result) => result.address);
};

/** 校验服务端外呼 URL：仅 http/https，host 解析出的每个地址都必须是公网地址。 */
export async function assertPublicEndpoint(rawUrl: string, lookupHost: LookupHost = dnsLookupHost): Promise<URL> {
  return (await resolvePublicEndpoint(rawUrl, lookupHost)).url;
}

/**
 * 校验并解析外呼端点，返回**已验证的连接地址**。complete() 只连接返回的地址
 * （node http/https 直连 IP、自定义 Host/SNI），不再让传输层二次做 DNS 解析——
 * 从根上消除「校验后 DNS rebinding 到私网」的 TOCTOU 窗口。
 */
export async function resolvePublicEndpoint(
  rawUrl: string,
  lookupHost: LookupHost = dnsLookupHost
): Promise<{ url: URL; addresses: string[] }> {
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
  } else if (looksNumericLiteral(hostname)) {
    // 数字字面量形态（十进制/十六进制/八进制 IPv4 变体）不做 DNS，直接拒绝
    throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint 拒绝数字字面量 host：${hostname}`);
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
  return { url, addresses };
}

// ---- env 配置解析 ----

export function aiGatewayConfigFromEnv(env: Record<string, string | undefined>): AIGatewayConfig | null {
  const baseUrl = env.LEARNING_STUDIO_AI_BASE_URL?.trim();
  const model = env.LEARNING_STUDIO_AI_MODEL?.trim();
  if (!baseUrl || !model) return null;
  const apiKeyHeader = env.LEARNING_STUDIO_AI_AUTH_HEADER?.trim().toLowerCase() === "api-key"
    ? "api-key"
    : undefined;
  return {
    baseUrl,
    apiKey: env.LEARNING_STUDIO_AI_API_KEY?.trim() || undefined,
    ...(apiKeyHeader ? { apiKeyHeader } : {}),
    model,
    timeoutMs: Number(env.LEARNING_STUDIO_AI_TIMEOUT_MS) || 30_000
  };
}

function completionEndpointUrl(baseUrl: URL): URL {
  const endpoint = new URL(baseUrl.href);
  const pathname = endpoint.pathname.replace(/\/+$/, "");
  if (!pathname.endsWith("/chat/completions")) {
    endpoint.pathname = `${pathname}/chat/completions`;
  } else {
    endpoint.pathname = pathname;
  }
  return endpoint;
}

// ---- OpenAI 兼容 HTTP 网关（固定 IP 直连、拒绝重定向、流式 SSE）----

/**
 * 2026-10-13：改用流式请求（stream: true）。活动草稿等大生成（max_tokens 12000）
 * 在非流式下要等模型全部生成完才返回首个字节，慢供应商 10+ 分钟无字节，任何空闲
 * 超时都会误杀（实测 240s/600s 均超时）。流式下生成期间持续有 SSE 块到达，每个块
 * 重置空闲超时，但独立的总时长计时器仍使用 timeoutMs，避免上游持续心跳导致无限等待。
 */
function contentFromSseBody(body: string): string {
  let content = "";
  let sawDone = false;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith(":")) continue; // 注释/心跳行
    if (!line.startsWith("data:")) continue;
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") { sawDone = true; continue; }
    let chunk: unknown;
    try { chunk = JSON.parse(payload); } catch { continue; } // 单块损坏不判整体失败，交由最终内容校验
    const choice = (chunk as { choices?: Array<{ delta?: { content?: unknown }; message?: { content?: unknown } }> })?.choices?.[0];
    const delta = choice?.delta?.content;
    if (typeof delta === "string") { content += delta; continue; }
    const message = choice?.message?.content; // 少数供应商在流式里一次性给完整 message
    if (typeof message === "string") content += message;
  }
  if (content === "" && !sawDone) return ""; // 无任何有效块：交给调用方按缺少内容报错
  return content;
}

export interface PostJsonOptions {
  url: URL;
  /** 已验证的连接地址（直连此 IP，不再二次解析 DNS）。 */
  pinnedAddress: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  signal?:AbortSignal;
  onProgress?:(progress:AIStreamProgress)=>void;
}

export type PostJson = (options: PostJsonOptions) => Promise<{ status: number; body: string }>;

/** 生产传输实现：node http/https 直连 pinnedAddress（Host 头与 TLS SNI 用原域名），不跟随重定向。 */
export function nodePostJson(options: PostJsonOptions): Promise<{ status: number; body: string }> {
  const { url, pinnedAddress, headers, body, timeoutMs } = options;
  const secure = url.protocol === "https:";
  const port = url.port ? Number(url.port) : secure ? 443 : 80;
  const hostHeader = url.port ? `${url.hostname}:${url.port}` : url.hostname;
  return new Promise((resolve, reject) => {
    let settled=false;
    const progress:AIStreamProgress={startedAt:new Date().toISOString(),firstByteAt:null,lastDataAt:null,doneAt:null,bytesReceived:0,contentCharacters:0,reasoningCharacters:0,finishReason:null};
    const report=()=>options.onProgress?.({...progress});
    const decoder=new StringDecoder('utf8');let pending='';
    const parseLine=(line:string)=>{
      if(!line.startsWith('data:'))return;
      const data=line.slice(5).trim();
      if(data==='[DONE]'){progress.doneAt=new Date().toISOString();return;}
      try{const value=JSON.parse(data),choice=value.choices?.[0],delta=choice?.delta??choice?.message;
        if(typeof delta?.content==='string')progress.contentCharacters+=delta.content.length;
        if(typeof delta?.reasoning_content==='string')progress.reasoningCharacters+=delta.reasoning_content.length;
        if(typeof choice?.finish_reason==='string')progress.finishReason=choice.finish_reason;
      }catch{/* Partial/invalid SSE events are not accepted as model content. */}
    };
    const request = (secure ? https : http).request(
      {
        host: pinnedAddress,
        port,
        method: "POST",
        path: `${url.pathname}${url.search}`,
        headers: { ...headers, Host: hostHeader },
        servername: secure ? url.hostname : undefined, // TLS SNI 与证书校验仍针对原域名
        timeout: timeoutMs,
        ...(options.signal?{signal:options.signal}:{})
      },
      (response) => {
        const chunks: Buffer[] = [];
        const complete=()=>{
          if(settled)return;settled=true;clearTimeout(totalDeadline);report();
          resolve({status:response.statusCode??0,body:Buffer.concat(chunks).toString('utf8')});
        };
        response.on("data", (chunk: Buffer) => {
          chunks.push(chunk);progress.bytesReceived+=chunk.length;
          progress.firstByteAt??=new Date().toISOString();progress.lastDataAt=new Date().toISOString();
          pending+=decoder.write(chunk);const lines=pending.split(/\r?\n/);pending=lines.pop()??'';
          for(const line of lines)parseLine(line);report();
          if(progress.doneAt){complete();response.destroy();}
        });
        response.on("end", () => {
          pending+=decoder.end();if(pending)parseLine(pending);progress.doneAt??=new Date().toISOString();complete();
        });
        response.on("error", error => { if(!settled){settled=true;clearTimeout(totalDeadline);report();reject(error);} });
      }
    );
    const totalDeadline = setTimeout(() => request.destroy(new Error(`AI 请求总时长超时（${timeoutMs}ms）`)), timeoutMs);
    request.setTimeout(timeoutMs, () => request.destroy(new Error(`AI 连接空闲超时（${timeoutMs}ms）`)));
    request.on("error", error => { if(!settled){settled=true;clearTimeout(totalDeadline);report();reject(error);} });
    report();
    request.end(body, "utf8");
  });
}

export interface HttpAIGatewayDeps {
  /** 依赖注入：测试注入 stub（离线、不触网）。 */
  lookupHost?: LookupHost;
  postJson?: PostJson;
}

export class HttpAIGateway implements AIGateway {
  private readonly lookupHost: LookupHost;
  private readonly postJson: PostJson;

  constructor(private readonly config: AIGatewayConfig, deps: HttpAIGatewayDeps = {}) {
    this.lookupHost = deps.lookupHost ?? dnsLookupHost;
    this.postJson = deps.postJson ?? nodePostJson;
  }

  async complete(request: AIGatewayRequest, options: AIGatewayOptions = {}): Promise<string> {
    if(options.signal?.aborted)throw new AIGatewayError('REQUEST_FAILED','AI 请求已取消');
    // ① 校验 + 固定连接地址（此后不再有传输层 DNS 解析 → 无 rebinding/TOCTOU 窗口）
    const { url: baseUrl, addresses } = await resolvePublicEndpoint(this.config.baseUrl, this.lookupHost);
    if(options.signal?.aborted)throw new AIGatewayError('REQUEST_FAILED','AI 请求已取消');
    const url = completionEndpointUrl(baseUrl);
    const apiKeyHeaders: Record<string, string> = {};
    if (this.config.apiKey) {
      if (this.config.apiKeyHeader === "api-key") {
        apiKeyHeaders["api-key"] = this.config.apiKey;
      } else {
        apiKeyHeaders.Authorization = `Bearer ${this.config.apiKey}`;
      }
    }
    const providerBody = this.config.apiKeyHeader === "api-key"
      ? { stream: true, max_tokens: 12_000, chat_template_kwargs: { enable_thinking: request.providerThinking ?? false } }
      : { stream: true };
    let response: { status: number; body: string };
    try {
      response = await this.postJson({
        url,
        pinnedAddress: addresses[0],
        headers: {
          "Content-Type": "application/json",
          ...apiKeyHeaders
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user }
          ],
          ...providerBody
        }),
        timeoutMs: this.config.timeoutMs ?? 30_000,
        ...(options.signal?{signal:options.signal}:{}),
        ...(options.onProgress?{onProgress:options.onProgress}:{})
      });
    } catch (cause) {
      throw new AIGatewayError("REQUEST_FAILED", `AI 请求失败：${cause instanceof Error ? cause.message : String(cause)}`, cause);
    }
    // ② 拒绝重定向：逐跳重校验成本高且正常 AI endpoint 不应重定向 POST —— 一律不跟随
    if (response.status >= 300 && response.status < 400) {
      throw new AIGatewayError("REQUEST_FAILED", `AI endpoint 返回重定向（HTTP ${response.status}），已拒绝跟随`);
    }
    if (response.status < 200 || response.status >= 300) {
      throw new AIGatewayError("REQUEST_FAILED", `AI 服务返回 HTTP ${response.status}`);
    }
    // 流式优先：SSE 响应（任一行以 data: 开头，首行可能是注释/心跳）→ 累计增量内容；
    // 供应商忽略 stream 时回落整段 JSON。
    const trimmed = response.body.trimStart();
    if (/^data:/m.test(trimmed)) {
      const streamed = contentFromSseBody(response.body);
      if (streamed.trim() === "") {
        throw new AIGatewayError("INVALID_RESPONSE", "AI 流式响应缺少内容块");
      }
      return streamed;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(response.body);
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
