import { describe, expect, it } from "vitest";
import { extractJson } from "../../src/modules/ai/extract-json.js";

describe("extractJson（共享模块回归：三处生成器共用）", () => {
  it("纯 JSON 直接解析", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });
  it("markdown 代码围栏（含大写与 BOM）", () => {
    const bom = String.fromCharCode(0xfeff);
    expect(extractJson(bom + "```JSON\n{\"a\":2}\n```")).toEqual({ a: 2 });
  });
  it("JSON 前后附带说明文字 → 恢复配平对象（含转义引号）", () => {
    const wrapped = `这是生成结果：\n{"msg":"他说 \\"你好\\"","n":{"m":1}}\n以上。`;
    expect(extractJson(wrapped)).toEqual({ msg: '他说 "你好"', n: { m: 1 } });
  });
  it("完全无 JSON → 抛出（调用方映射 INVALID_RESPONSE）", () => {
    expect(() => extractJson("这不是 JSON")).toThrow();
  });
});
