// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { TeachingText } from "../../src/web/components/TeachingFormula.js";
afterEach(cleanup);
it("typesets the real model paragraph without altering its surrounding explanation", () => {
  const text = String.raw`指数 $N$ 表示将 $(1+r)$ 连续乘 $N$ 次，而不是 $1+N\times r$。`;
  const { container } = render(<p><TeachingText text={text} /></p>);
  expect(container.querySelectorAll("math")).toHaveLength(4);
  expect(container.textContent).toBe("指数 N 表示将 (1+r) 连续乘 N 次，而不是 1+N×r。");
  expect(container.querySelector("math")?.getAttribute("aria-label")).toBe("$N$");
});
it("supports parenthesis-delimited inline fractions and scripts", () => {
  const { container } = render(<TeachingText text={String.raw`现值为 \(PV=\frac{FV}{(1+r)^N}\)，先统一时点。`} />);
  expect(container.querySelector("math mfrac msup")).not.toBeNull();
  expect(container.textContent).toContain("，先统一时点。");
});
it.each([String.raw`价格 \$100，预算 \$200。`, "价格$100，预算$200。", "Prices $100 and $200.", "Prices $100/month or $200/year.", "Prices $100 (USD) or $200.", "Prices $100 + $200.", String.raw`Prices $100 \times $200.`, "金额 $100$", "未闭合 $N+1", String.raw`未知 $\unsupported{x}$ 原样保留。`, String.raw`未闭合 \(N+1`, String.raw`显示 $$N$$ 原样保留。`, "普通 <code>PV</code> 文本", String.raw`不要猜测 N\times r`])("retains uncertain, escaped, unclosed, or unmarked text in full: %s", text => {
  const { container } = render(<TeachingText text={text} />);
  expect(container.querySelector("math")).toBeNull();
  expect(container.textContent).toBe(text);
});
it("renders explicit model HTML-like content only as safe text", () => {
  const text = String.raw`公式 $\text{<img src=x onerror=alert(1)>}$ 之后`;
  const { container } = render(<TeachingText text={text} />);
  expect(container.querySelector("img, script")).toBeNull();
  expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
});
it("retains an unsupported segment while still typesetting a later valid segment", () => {
  const text = String.raw`先看 $\unknown{r}$，再看 $r^2$。`;
  const { container } = render(<TeachingText text={text} />);
  expect(container.querySelectorAll("math")).toHaveLength(1);
  expect(container.textContent).toContain(String.raw`先看 $\unknown{r}$，再看 `);
  expect(container.querySelector("msup")).not.toBeNull();
});
