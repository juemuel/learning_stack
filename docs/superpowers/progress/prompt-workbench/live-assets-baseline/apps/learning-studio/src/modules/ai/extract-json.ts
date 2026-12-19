/**
 * 从 AI 返回文本中解析 JSON（各生成器共用）：剥 BOM 与 markdown 代码围栏；
 * 对在 JSON 前后附带说明文字的 provider，恢复一个配平的顶层对象——
 * 不放松其后的 Schema 校验。
 */
export function extractJson(content: string): unknown {
  const normalized = content.replace(/^\uFEFF/, "").trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(normalized);
  const raw = (fenced ? fenced[1] : normalized).trim().replace(/^\uFEFF/, "");
  try {
    return JSON.parse(raw);
  } catch (directError) {
    // 有些 OpenAI 兼容 provider 会在 JSON 外附一句前言/后缀：恢复一个配平对象
    for (let start = raw.indexOf("{"); start >= 0; start = raw.indexOf("{", start + 1)) {
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let index = start; index < raw.length; index += 1) {
        const character = raw[index];
        if (inString) {
          if (escaped) escaped = false;
          else if (character === "\\") escaped = true;
          else if (character === '"') inString = false;
          continue;
        }
        if (character === '"') {
          inString = true;
          continue;
        }
        if (character === "{") depth += 1;
        if (character === "}") {
          depth -= 1;
          if (depth === 0) {
            try {
              return JSON.parse(raw.slice(start, index + 1));
            } catch {
              break;
            }
          }
        }
      }
    }
    throw directError;
  }
}
