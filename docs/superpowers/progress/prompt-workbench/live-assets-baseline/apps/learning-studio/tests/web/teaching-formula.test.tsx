// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { TeachingFormula, parseTeachingFormula } from "../../src/web/components/TeachingFormula.js";
afterEach(cleanup);
it.each(["FV=PV*(1+r)^N", "PV=FV/(1+r)^N", String.raw`FV=PV\times(1+r)^{N}`, String.raw`PV=\frac{FV}{(1+r)^N}`, String.raw`r=5\%`, String.raw`\text{未来值}=100\times1.05^2`, "FV=100×1.05²", String.raw`\sqrt{\frac{FV}{PV}}-1`, String.raw`FV=PV\left(1+r\right)^{N}`])("renders supported notation without raw TeX code: %s", latex => {
  const { container } = render(<TeachingFormula latex={latex} />);
  expect(container.querySelector("math")).not.toBeNull();
  expect(container.querySelector("code")).toBeNull();
  expect(container.querySelector("math")?.getAttribute("aria-label")).toBe(latex);
});
it.each([String.raw`\unknown{PV}`, String.raw`FV=PV\n(1+r)^N`, String.raw`FV=PV^{`, "(1+r", "x_", String.raw`\frac{x}`, String.raw`\text{bad\command}`, "x".repeat(8193)])("preserves unsupported or malformed notation exactly: %s", latex => {
  const { container } = render(<TeachingFormula latex={latex} />);
  expect(container.querySelector("math")).toBeNull();
  expect(container.querySelector("code")?.textContent).toBe(latex);
});
it("never interprets model formula text as HTML or script", () => {
  const latex = String.raw`\text{<img src=x onerror=alert(1)>}`;
  const { container } = render(<TeachingFormula latex={latex} />);
  expect(container.querySelector("img, script")).toBeNull();
  expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
});
it("bounds deeply nested notation and preserves its full original text", () => {
  const latex = "{".repeat(100) + "x" + "}".repeat(100);
  expect(parseTeachingFormula(latex)).toBeNull();
});

it.each([String.raw`\mathrm{r_t}`, String.raw`\mathrm{x^2}`, String.raw`\operatorname{x^2}`])("preserves mathematical scripts in roman/operator groups or falls back completely: %s", latex => {
  const { container } = render(<TeachingFormula latex={latex} />);
  const script = container.querySelector("msub, msup");
  const fallback = container.querySelector("code");
  expect(Boolean(script) || fallback?.textContent === latex).toBe(true);
});
it.each([String.raw`\constructor`, String.raw`\toString`, String.raw`\valueOf`, String.raw`\__proto__`])("rejects inherited symbol names and preserves the entire formula: %s", latex => {
  const { container } = render(<TeachingFormula latex={latex} />);
  expect(container.querySelector("math")).toBeNull();
  expect(container.querySelector("code")?.textContent).toBe(latex);
});
it("keeps scripts inside text groups literal rather than treating them as math", () => {
  const { container } = render(<TeachingFormula latex={String.raw`\text{r_t and x^2}`} />);
  expect(container.querySelector("mtext")?.textContent).toBe("r_t and x^2");
  expect(container.querySelector("msub, msup")).toBeNull();
});

it.each(["$", "$$", "$$$$", "$ $", String.raw`\[\]`, "", "   "])("does not mark empty or malformed math wrappers as typeset: %s", latex => {
  const { container } = render(<TeachingFormula latex={latex} />);
  expect(container.querySelector("math")).toBeNull();
  expect(container.querySelector("code")?.textContent).toBe(latex);
});
