import http from "node:http";
import { AddressInfo } from "node:net";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  AIGatewayError,
  HttpAIGateway,
  aiGatewayConfigFromEnv,
  assertPublicEndpoint,
  isBlockedAddress,
  looksNumericLiteral,
  nodePostJson,
  resolvePublicEndpoint
} from "../../src/modules/ai/ai-gateway.js";
import type { PostJson } from "../../src/modules/ai/ai-gateway.js";

describe("isBlockedAddress", () => {
  it("环回/私有/链路本地/保留/组播被拒；公网地址放行", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.1.1", "0.0.0.1", "224.0.0.1", "255.255.255.255"]) {
      expect(isBlockedAddress(address)).toBe(true);
    }
    for (const address of ["::1", "fc00::1", "fd12::1", "fe80::1", "ff0e::1", "::"]) {
      expect(isBlockedAddress(address)).toBe(true);
    }
    // IPv4-mapped IPv6 两种写法都被拒（::ffff:0:0/96）
    expect(isBlockedAddress("::ffff:10.0.0.1")).toBe(true);
    expect(isBlockedAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedAddress("::ffff:7f00:1")).toBe(true); // 十六进制字形式
    expect(isBlockedAddress("[::ffff:7f00:1]")).toBe(true);
    expect(isBlockedAddress("::ffff:93.184.216.34")).toBe(true); // 即使映射的是公网 v4 也拒（无合法用途）
    // 公网
    expect(isBlockedAddress("93.184.216.34")).toBe(false);
    expect(isBlockedAddress("2606:4700::1111")).toBe(false);
    // 非 IP 一律视为不通过
    expect(isBlockedAddress("not-an-ip")).toBe(true);
  });
});

describe("looksNumericLiteral（inet_aton 数字变体）", () => {
  it("十进制/十六进制/八进制/短式 IPv4 字面量全部识别", () => {
    for (const hostname of ["2130706433", "0x7f000001", "0x7f.0.0.1", "127.1", "0177.0.0.1", "1e2", "0x16.16.16.16"]) {
      expect(looksNumericLiteral(hostname)).toBe(true);
    }
    // 正常域名不算（至少一个 label 含十六进制之外的字母）
    for (const hostname of ["api.example.com", "v1.gpt.example", "localhost", "example.io"]) {
      expect(looksNumericLiteral(hostname)).toBe(false);
    }
  });
});

describe("assertPublicEndpoint / resolvePublicEndpoint", () => {
  const lookup = async (hostname: string) => {
    if (hostname === "private.example.com") return ["10.0.0.7"];
    if (hostname === "mixed.example.com") return ["93.184.216.34", "192.168.0.2"];
    if (hostname === "rebinding.example.com") return ["93.184.216.34"];
    if (hostname === "public.example.com") return ["93.184.216.34"];
    throw new Error("ENOTFOUND");
  };

  it("仅允许 http/https", async () => {
    await expect(assertPublicEndpoint("ftp://public.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("file:///etc/passwd", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
  });

  it("localhost/环回/私有/混合地址/解析失败被拒；数字字面量 host 不做 DNS 直接拒绝", async () => {
    await expect(assertPublicEndpoint("http://localhost:4310/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("http://127.0.0.1:4310/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("https://private.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("https://mixed.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("https://no-such.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("http://2130706433/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("http://0x7f000001/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("http://127.1/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
  });

  it("公网 host 通过并返回已验证的连接地址（供传输层固定直连）", async () => {
    const { url, addresses } = await resolvePublicEndpoint("https://public.example.com/v1", lookup);
    expect(url.href).toBe("https://public.example.com/v1");
    expect(addresses).toEqual(["93.184.216.34"]);
  });
});

describe("aiGatewayConfigFromEnv", () => {
  it("缺 baseUrl 或 model → null；齐备 → config", () => {
    expect(aiGatewayConfigFromEnv({})).toBeNull();
    expect(aiGatewayConfigFromEnv({ LEARNING_STUDIO_AI_BASE_URL: "https://public.example.com/v1" })).toBeNull();
    expect(aiGatewayConfigFromEnv({ LEARNING_STUDIO_AI_MODEL: "gpt-x" })).toBeNull();
    expect(aiGatewayConfigFromEnv({
      LEARNING_STUDIO_AI_BASE_URL: " https://public.example.com/v1 ",
      LEARNING_STUDIO_AI_MODEL: " gpt-x ",
      LEARNING_STUDIO_AI_API_KEY: " sk-1 "
    })).toEqual({
      baseUrl: "https://public.example.com/v1",
      apiKey: "sk-1",
      model: "gpt-x",
      timeoutMs: 30000
    });
  });

  it("支持显式 api-key 认证模式（Dots）", () => {
    expect(aiGatewayConfigFromEnv({
      LEARNING_STUDIO_AI_BASE_URL: "https://public.example.com/v1",
      LEARNING_STUDIO_AI_MODEL: "dots3-note-prev",
      LEARNING_STUDIO_AI_API_KEY: "secret",
      LEARNING_STUDIO_AI_AUTH_HEADER: "api-key"
    })).toMatchObject({
      apiKey: "secret",
      apiKeyHeader: "api-key"
    });
  });
});

describe("HttpAIGateway.complete", () => {
  const config = { baseUrl: "https://public.example.com/v1", model: "gpt-x", apiKey: "sk-1" };
  const lookup = async () => ["93.184.216.34"];

  function okPost(body: unknown): PostJson {
    return async () => ({ status: 200, body: JSON.stringify(body) });
  }

  it("OpenAI 兼容请求体 + 固定直连已验证地址（rebinding 无窗口）", async () => {
    const postJson = vi.fn(okPost({ choices: [{ message: { content: "{\"title\":\"日语入门\"}" } }] }));
    const gateway = new HttpAIGateway(config, { lookupHost: lookup, postJson });
    const content = await gateway.complete({ system: "sys", user: "usr" });
    expect(content).toBe("{\"title\":\"日语入门\"}");

    expect(postJson).toHaveBeenCalledTimes(1);
    const options = postJson.mock.calls[0][0];
    expect(options.pinnedAddress).toBe("93.184.216.34"); // 只连接本次校验过的地址
    expect(`${options.url.origin}${options.url.pathname}`).toBe("https://public.example.com/v1/chat/completions");
    expect(options.headers.Authorization).toBe("Bearer sk-1");
    const body = JSON.parse(options.body) as { model: string; messages: Array<{ role: string; content: string }> };
    expect(body.model).toBe("gpt-x");
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "usr" }
    ]);
  });

  it("Dots 模式发送 api-key 请求头且不发送 Bearer 头", async () => {
    const postJson = vi.fn(okPost({ choices: [{ message: { content: "{}" } }] }));
    const gateway = new HttpAIGateway(
      { baseUrl: "https://public.example.com/v1", model: "dots3-note-prev", apiKey: "dots-secret", apiKeyHeader: "api-key" },
      { lookupHost: lookup, postJson }
    );

    await gateway.complete({ system: "sys", user: "usr" });

    const options = postJson.mock.calls[0][0];
    expect(options.headers["api-key"]).toBe("dots-secret");
    expect(options.headers.Authorization).toBeUndefined();
    expect(`${options.url.origin}${options.url.pathname}`).toBe("https://public.example.com/v1/chat/completions");
    const body = JSON.parse(options.body) as {
      stream?: boolean;
      max_tokens?: number;
      chat_template_kwargs?: { enable_thinking?: boolean };
    };
    expect(body.stream).toBe(true);
    expect(body.max_tokens).toBeGreaterThanOrEqual(8000);
    expect(body.chat_template_kwargs?.enable_thinking).toBe(false);
  });

  it("完整 chat/completions 地址不会重复追加路径", async () => {
    const postJson = vi.fn(okPost({ choices: [{ message: { content: "{}" } }] }));
    const gateway = new HttpAIGateway(
      { baseUrl: "https://public.example.com/v1/chat/completions", model: "dots3-note-prev" },
      { lookupHost: lookup, postJson }
    );

    await gateway.complete({ system: "sys", user: "usr" });

    const options = postJson.mock.calls[0][0];
    expect(options.url.pathname).toBe("/v1/chat/completions");
  });

  it("重定向（3xx）一律拒绝跟随", async () => {
    const gateway = new HttpAIGateway(config, {
      lookupHost: lookup,
      postJson: async () => ({ status: 302, body: "" })
    });
    await expect(gateway.complete({ system: "s", user: "u" })).rejects.toMatchObject({
      reason: "REQUEST_FAILED"
    });
    await expect(gateway.complete({ system: "s", user: "u" })).rejects.toThrow(/重定向/);
  });

  it("非 2xx → REQUEST_FAILED；缺 content → INVALID_RESPONSE；传输错误 → REQUEST_FAILED", async () => {
    const fail = new HttpAIGateway(config, { lookupHost: lookup, postJson: async () => ({ status: 503, body: "{}" }) });
    await expect(fail.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "REQUEST_FAILED" });

    const noContent = new HttpAIGateway(config, { lookupHost: lookup, postJson: okPost({ choices: [] }) });
    await expect(noContent.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const badJson = new HttpAIGateway(config, { lookupHost: lookup, postJson: async () => ({ status: 200, body: "not-json" }) });
    await expect(badJson.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const netFail = new HttpAIGateway(config, {
      lookupHost: lookup,
      postJson: async () => {
        throw new TypeError("socket hang up");
      }
    });
    await expect(netFail.complete({ system: "s", user: "u" })).rejects.toBeInstanceOf(AIGatewayError);
  });

  it("SSRF：endpoint 解析到私有地址 → BLOCKED_ENDPOINT 且不发请求", async () => {
    const postJson = vi.fn(okPost({}));
    const gateway = new HttpAIGateway(
      { baseUrl: "https://private.example.com/v1", model: "gpt-x" },
      { lookupHost: async () => ["10.0.0.7"], postJson }
    );
    await expect(gateway.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    expect(postJson).not.toHaveBeenCalled();
  });

  it("真机负例：localhost 上真实监听的服务也被拒绝（连接数 0）", async () => {
    let connections = 0;
    const server = http.createServer((_req, res) => {
      connections += 1;
      res.end("{}");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const gateway = new HttpAIGateway({ baseUrl: `http://127.0.0.1:${port}/v1`, model: "gpt-x" }, { postJson: okPost({}) });
      await expect(gateway.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
      expect(connections).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

afterAll(() => {
  // 让 vitest 干净退出（http agent sockets）
});

it.each([undefined, false, true])('api-key request maps internal provider thinking %s without changing content or token budget', async providerThinking => {
  const postJson = vi.fn<PostJson>(async () => ({status:200,body:JSON.stringify({choices:[{message:{content:'<think>literal content</think>{}',reasoning_content:'separate reasoning is not content'}}]})}));
  const gateway = new HttpAIGateway({baseUrl:'https://public.example.com/v1',model:'offline-test',apiKeyHeader:'api-key'}, {lookupHost:async()=>['93.184.216.34'],postJson});
  expect(await gateway.complete({system:'sys',user:'usr',...(providerThinking === undefined ? {} : {providerThinking})})).toBe('<think>literal content</think>{}');
  const body=JSON.parse(postJson.mock.calls[0]![0]!.body);
  expect(body.chat_template_kwargs).toEqual({enable_thinking:providerThinking ?? false});
  expect(body.stream).toBe(true);expect(body.max_tokens).toBe(12000);
  expect(body.messages).toEqual([{role:'system',content:'sys'},{role:'user',content:'usr'}]);
  expect(postJson).toHaveBeenCalledTimes(1);
});
it('Bearer ignores internal provider thinking and does not add provider-specific wire fields',async()=>{
  const postJson=vi.fn<PostJson>(async()=>({status:200,body:JSON.stringify({choices:[{message:{content:'{}'}}]})}));
  const gateway=new HttpAIGateway({baseUrl:'https://public.example.com/v1',model:'offline-test'}, {lookupHost:async()=>['93.184.216.34'],postJson});
  await gateway.complete({system:'sys',user:'usr',providerThinking:true});
  expect(JSON.parse(postJson.mock.calls[0]![0]!.body)).toEqual({model:'offline-test',stream:true,messages:[{role:'system',content:'sys'},{role:'user',content:'usr'}]});
});
it('streaming SSE response accumulates delta content across chunks and tolerates comments or broken blocks',async()=>{
  const sse=[
    ': keep-alive comment',
    'data: {"choices":[{"delta":{"content":"{\\"title\\":"}}]}',
    '',
    'data: {"choices":[{"delta":{"content":"\\"流式\\"}"}}]}',
    'data: not-json-broken-block',
    'data: {"choices":[{"delta":{}}]}',
    'data: [DONE]'
  ].join("\n");
  const gateway=new HttpAIGateway({baseUrl:'https://public.example.com/v1',model:'offline-test'}, {lookupHost:async()=>['93.184.216.34'],postJson:async()=>({status:200,body:sse})});
  expect(await gateway.complete({system:'sys',user:'usr'})).toBe('{"title":"流式"}');
});
it('streaming SSE response falls back to full message chunk when provider sends message instead of delta',async()=>{
  const sse='data: {"choices":[{"message":{"content":"{\\"ok\\":true}"}}]}\ndata: [DONE]';
  const gateway=new HttpAIGateway({baseUrl:'https://public.example.com/v1',model:'offline-test'}, {lookupHost:async()=>['93.184.216.34'],postJson:async()=>({status:200,body:sse})});
  expect(await gateway.complete({system:'sys',user:'usr'})).toBe('{\"ok\":true}');
});
it('streaming SSE response with no content blocks is INVALID_RESPONSE',async()=>{
  const gateway=new HttpAIGateway({baseUrl:'https://public.example.com/v1',model:'offline-test'}, {lookupHost:async()=>['93.184.216.34'],postJson:async()=>({status:200,body:'data: [DONE]'})});
  await expect(gateway.complete({system:'sys',user:'usr'})).rejects.toMatchObject({reason:'INVALID_RESPONSE'});
});
it('reasoning-only provider response remains invalid rather than replacing normal content',async()=>{
  const gateway=new HttpAIGateway({baseUrl:'https://public.example.com/v1',model:'offline-test',apiKeyHeader:'api-key'}, {lookupHost:async()=>['93.184.216.34'],postJson:async()=>({status:200,body:JSON.stringify({choices:[{message:{reasoning_content:'{}'}}]})})});
  await expect(gateway.complete({system:'sys',user:'usr',providerThinking:true})).rejects.toMatchObject({reason:'INVALID_RESPONSE'});
});

it('a continuously streaming heartbeat cannot extend the total request deadline', async () => {
  let heartbeatCount = 0;
  const server = http.createServer((_req, response) => {
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const heartbeat = setInterval(() => { heartbeatCount++; response.write(': heartbeat\n\n'); }, 10);
    // The old transport only returns when the upstream finishes, despite continuous heartbeats.
    const finish = setTimeout(() => response.end('data: [DONE]\n\n'), 500);
    response.on('close', () => { clearInterval(heartbeat); clearTimeout(finish); });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    await expect(nodePostJson({ url: new URL(`http://localhost:${port}/chat/completions`), pinnedAddress: '127.0.0.1', headers: {}, body: '{}', timeoutMs: 120 })).rejects.toThrow(/总时长/);
    expect(heartbeatCount).toBeGreaterThan(1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

it('a complete streaming response within the deadline retains every content chunk', async () => {
  const first = 'data: {"choices":[{"delta":{"content":"hello"}}]}\n\n';
  const last = 'data: {"choices":[{"delta":{"content":" world"}}]}\n\ndata: [DONE]\n\n';
  const server = http.createServer((_req, response) => {
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.write(first);
    const finish = setTimeout(() => response.end(last), 10);
    response.on('close', () => clearTimeout(finish));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = (server.address() as AddressInfo).port;
    expect(await nodePostJson({ url: new URL(`http://localhost:${port}/chat/completions`), pinnedAddress: '127.0.0.1', headers: {}, body: '{}', timeoutMs: 500 })).toEqual({ status: 200, body: first + last });
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

it('SSE DONE completes without waiting for HTTP EOF and reports only progress metadata',async()=>{
 const progress:any[]=[];
 const server=http.createServer((_req,response)=>{
  response.writeHead(200,{'Content-Type':'text/event-stream'});
  response.write('data: {"choices":[{"delta":{"reasoning_content":"private-reasoning"}}]}\n\n');
  response.write('data: {"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\n');
  response.write('data: [DO');
  const finish=setTimeout(()=>response.write('NE]\n\n'),10);
  response.on('close',()=>clearTimeout(finish));
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const port=(server.address() as AddressInfo).port;
  const result=await nodePostJson({url:new URL(`http://localhost:${port}/chat/completions`),pinnedAddress:'127.0.0.1',headers:{},body:'{}',timeoutMs:120,onProgress:(p:any)=>progress.push(p)});
  expect(result.body).toContain('[DONE]');
  expect(progress.at(-1)).toMatchObject({contentCharacters:2,reasoningCharacters:17,finishReason:'stop'});
  expect(progress.at(-1).doneAt).toEqual(expect.any(String));
  expect(JSON.stringify(progress)).not.toContain('private-reasoning');
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

it('cancellation aborts an in-flight HTTP request',async()=>{
 const controller=new AbortController();
 const server=http.createServer((_req,response)=>{response.writeHead(200);response.write('partial');controller.abort();});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const port=(server.address() as AddressInfo).port;
  await expect(nodePostJson({url:new URL(`http://localhost:${port}/chat/completions`),pinnedAddress:'127.0.0.1',headers:{},body:'{}',timeoutMs:1000,signal:controller.signal})).rejects.toMatchObject({name:'AbortError'});
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

it('EOF without DONE produces a terminal progress update with final counters',async()=>{
 const progress:any[]=[];
 const server=http.createServer((_req,response)=>{
  response.writeHead(200,{'Content-Type':'text/event-stream'});
  response.end('data: {"choices":[{"delta":{"content":"abc"},"finish_reason":"stop"}]}\n\n');
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const port=(server.address() as AddressInfo).port;
  await nodePostJson({url:new URL(`http://localhost:${port}/chat/completions`),pinnedAddress:'127.0.0.1',headers:{},body:'{}',timeoutMs:500,onProgress:p=>progress.push(p)});
  expect(progress.at(-1)).toMatchObject({contentCharacters:3,finishReason:'stop',doneAt:expect.any(String)});
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
