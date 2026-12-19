import { createElement, type ReactNode } from "react";

type MathNode = { tag: string; text?: string; children?: MathNode[] };
const node = (tag: string, children: MathNode[]): MathNode => ({ tag, children });
const symbols: Record<string, string> = { times: "×", cdot: "·", div: "÷", approx: "≈", neq: "≠", le: "≤", leq: "≤", ge: "≥", geq: "≥", pm: "±", infty: "∞", sum: "∑", prod: "∏", alpha: "α", beta: "β", gamma: "γ", delta: "δ", Delta: "Δ", sigma: "σ", Sigma: "Σ", mu: "μ", pi: "π", theta: "θ", rho: "ρ", lambda: "λ", to: "→", rightarrow: "→" };

/** A deliberately bounded TeX subset, rendered only as React-owned MathML nodes.
 * Unsupported or malformed input falls back in full, so notation is never silently erased. */
export function parseTeachingFormula(source: string): MathNode | null {
  if (source.length > 8192) return null;
  let text = source.trim();
  if (text.startsWith("$$")) {
    if (text.length <= 4 || !text.endsWith("$$")) return null;
    text = text.slice(2, -2);
  } else if (text.startsWith("$")) {
    if (text.length <= 2 || !text.endsWith("$")) return null;
    text = text.slice(1, -1);
  } else if (text.startsWith("\\[") || text.startsWith("\\(")) {
    const closing = text.startsWith("\\[") ? "\\]" : "\\)";
    if (text.length <= 4 || !text.endsWith(closing)) return null;
    text = text.slice(2, -2);
  }
  if (!text.trim()) return null;
  // Delimiter sizing changes typography only; preserve and validate the delimiters themselves.
  text = text.replace(/\\(?:left|right)(?=[()[\]])/g, "");
  let offset = 0, count = 0;
  const whitespace = () => { while (/\s/.test(text[offset] ?? "") && offset < text.length) offset++; };
  const sequence = (closing?: string, depth = 0): MathNode => {
    if (depth > 64) throw new Error("depth");
    const children: MathNode[] = [];
    while (offset < text.length) {
      whitespace();
      if (offset === text.length) break;
      if (closing && text[offset] === closing) { offset++; return node("mrow", children); }
      if (/[})\]]/.test(text[offset]!)) throw new Error("unbalanced");
      let base = atom(depth + 1);
      let lower: MathNode | undefined, upper: MathNode | undefined;
      whitespace();
      while (text[offset] === "_" || text[offset] === "^") {
        const marker = text[offset++];
        if ((marker === "_" && lower) || (marker === "^" && upper)) throw new Error("duplicate script");
        whitespace();
        const script = atom(depth + 1, true);
        if (marker === "_") lower = script; else upper = script;
        whitespace();
      }
      if (lower && upper) base = node("msubsup", [base, lower, upper]);
      else if (lower) base = node("msub", [base, lower]);
      else if (upper) base = node("msup", [base, upper]);
      children.push(base);
    }
    if (closing) throw new Error("unclosed");
    return node("mrow", children);
  };
  const argument = (depth: number): MathNode => {
    whitespace();
    if (text[offset] !== "{") throw new Error("missing group");
    offset++;
    return sequence("}", depth + 1);
  };
  const atom = (depth: number, single = false): MathNode => {
    if (++count > 4096 || depth > 64 || offset >= text.length) throw new Error("limit");
    const char = text[offset++]!;
    if (char === "{") return sequence("}", depth);
    if (char === "(" || char === "[") {
      const close = char === "(" ? ")" : "]";
      return node("mrow", [{ tag: "mo", text: char }, sequence(close, depth), { tag: "mo", text: close }]);
    }
    if (char === "\\") {
      const escaped = text[offset];
      if (escaped && "%{}_#$".includes(escaped)) { offset++; return { tag: "mo", text: escaped }; }
      if (escaped && ",;! ".includes(escaped)) { offset++; return { tag: "mtext", text: " " }; }
      const command = /^[A-Za-z]+/.exec(text.slice(offset))?.[0];
      if (!command) throw new Error("command");
      offset += command.length;
      if (command === "left" || command === "right") throw new Error("delimiter command");
      if (command === "frac" || command === "dfrac" || command === "tfrac") return node("mfrac", [argument(depth), argument(depth)]);
      if (command === "sqrt") return node("msqrt", [argument(depth)]);
      if (["text", "mathrm", "operatorname"].includes(command)) {
        whitespace();
        if (text[offset++] !== "{") throw new Error("text group");
        const end = text.indexOf("}", offset);
        if (end === -1) throw new Error("text group");
        const value = text.slice(offset, end);
        if (/[{\\]/.test(value)) throw new Error("nested text");
        // Roman/operator groups have mathematical scripts; do not render them as literal text.
        if (command !== "text" && /[_^]/.test(value)) throw new Error("unsupported roman script");
        offset = end + 1;
        return { tag: "mtext", text: value };
      }
      if (["ln", "log", "exp", "min", "max"].includes(command)) return { tag: "mi", text: command };
      if (Object.hasOwn(symbols, command)) return { tag: "mo", text: symbols[command] };
      throw new Error("unsupported command");
    }
    if (/[_^$})\]]/.test(char)) throw new Error("unexpected token");
    let value = char;
    const kind = /[0-9.]/.test(char) ? "mn" : /[A-Za-z\u0370-\u03ff]/.test(char) ? "mi" : "mo";
    if (!single && kind !== "mo") {
      const pattern = kind === "mn" ? /[0-9.]/ : /[A-Za-z\u0370-\u03ff]/;
      while (offset < text.length && pattern.test(text[offset]!)) value += text[offset++];
    }
    return { tag: kind, text: value };
  };
  try { return sequence(); } catch { return null; }
}

function mathElement(value: MathNode, key = "root"): ReactNode {
  return createElement(value.tag, { key }, value.text ?? value.children?.map((child, index) => mathElement(child, `${key}-${index}`)));
}
export function TeachingFormula({ latex }: { latex: string }) {
  const expression = parseTeachingFormula(latex);
  return <div className="teaching-formula" tabIndex={0} role="region" aria-label="教学公式">
    {expression ? createElement("math", { display: "block", "aria-label": latex }, mathElement(expression)) : <><code>{latex}</code><span className="formula-fallback-note">此公式暂以原始记法显示</span></>}
  </div>;
}

/** Render only explicit, valid inline notation. All uncertain text stays byte-for-byte literal. */
export function TeachingText({ text }: { text: string }) {
  const escapedAt = (index: number) => {
    let slashes = 0;
    while (index > 0 && text[--index] === "\\") slashes++;
    return slashes % 2 === 1;
  };
  const segments: ReactNode[] = [];
  let cursor = 0, literalStart = 0;
  while (cursor < text.length) {
    const dollar = text[cursor] === "$";
    const parenthesis = text.startsWith("\\(", cursor);
    if ((!dollar && !parenthesis) || escapedAt(cursor)) { cursor++; continue; }
    // Display wrappers belong in formula blocks, not in prose.
    if (dollar && (text[cursor + 1] === "$" || text[cursor - 1] === "$")) { cursor++; continue; }
    const openerSize = dollar ? 1 : 2;
    const closer = dollar ? "$" : "\\)";
    let end = text.indexOf(closer, cursor + openerSize);
    while (end !== -1 && escapedAt(end)) end = text.indexOf(closer, end + closer.length);
    if (end === -1 || (dollar && (text[end + 1] === "$" || text[end - 1] === "$"))) { cursor++; continue; }
    const source = text.slice(cursor, end + closer.length);
    const body = text.slice(cursor + openerSize, end).trim();
    // A pair of prices ($100 ... $200) is not an intentional math wrapper.
    // Be conservative with prose/currency; explicit mathematical operators remove ambiguity.
    const withoutText = body.replace(/\\text\{[^{}]*\}/g, "x");
    const anotherAmount = dollar && /^[+-]?\d/.test(body) && /^\s*[+-]?\d/.test(text.slice(end + closer.length));
    const ambiguous = anotherAmount || /[=+*/×−-]\s*$/.test(body)
      || /\\(?:times|cdot|div)\s*$/.test(body)
      || /[\u3400-\u9fff]/.test(withoutText)
      || /^[+-]?\d[\d.,\s]*$/.test(body)
      || (/^\d/.test(body) && !/[=+*/^_\\()×−-]/.test(body))
      || (/^[A-Za-z]+\s+[A-Za-z\s]+$/.test(body));
    const expression = ambiguous ? null : parseTeachingFormula(source);
    if (expression) {
      segments.push(text.slice(literalStart, cursor));
      segments.push(createElement("math", { key: cursor, display: "inline", className: "teaching-inline-formula", "aria-label": source }, mathElement(expression)));
      literalStart = end + closer.length;
    }
    cursor = end + closer.length;
  }
  segments.push(text.slice(literalStart));
  return <>{segments}</>;
}
