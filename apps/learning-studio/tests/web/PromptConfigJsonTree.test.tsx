// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { PromptConfigJsonTree } from '../../src/web/components/PromptConfigJsonTree.js';
afterEach(cleanup);
it('JSON tree preserves primitive types and array indices instead of flattening nested data', () => {
  render(<PromptConfigJsonTree value={{ nullable: null, number: 42, boolean: false, text: 'short', values: [1, true, { inside: 'deep' }], empty: {} }}/>);
  expect(screen.getByText('null')).toBeInTheDocument(); expect(screen.getByText('42')).toBeInTheDocument(); expect(screen.getByText('false')).toBeInTheDocument(); expect(screen.getByText('"short"')).toBeInTheDocument();
  const array = screen.getByRole('button', { name: /values.*数组.*3/ }); expect(array).toHaveAttribute('aria-expanded', 'false'); fireEvent.click(array); expect(screen.getByText('1')).toBeInTheDocument(); expect(screen.getByText('true')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /\[2\].*对象.*1/ })); expect(screen.getByText('"deep"')).toBeInTheDocument(); expect(screen.getByRole('button', { name: /empty.*对象.*0/ })).toBeInTheDocument();
});
it('JSON tree dotted literal keys and nested paths expand independently', () => {
  render(<PromptConfigJsonTree value={{ texts: { 'a.b': { marker: 'literal dot' }, a: { b: { marker: 'nested path' } } } }}/>);
  const literal = screen.getByRole('button', { name: /^a\.b.*对象/ }); fireEvent.click(literal); expect(screen.getByText('"literal dot"')).toBeInTheDocument(); expect(screen.queryByText('"nested path"')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^a：.*对象/ })); fireEvent.click(screen.getByRole('button', { name: /^b：.*对象/ })); expect(screen.getByText('"nested path"')).toBeInTheDocument(); fireEvent.click(literal); expect(screen.queryByText('"literal dot"')).not.toBeInTheDocument(); expect(screen.getByText('"nested path"')).toBeInTheDocument();
});
it('long newline strings open by native keyboard and preserve original safe text', async () => {
  const text = '<img src=x onerror="unsafe">\n原始换行 ' + '长文字'.repeat(60), { container } = render(<PromptConfigJsonTree value={{ texts: { guide: text } }}/>);
  const button = screen.getByRole('button', { name: /^guide.*字符串/ }); expect(button).toHaveAttribute('aria-expanded', 'false'); expect(screen.queryByLabelText('文本原文 guide')).not.toBeInTheDocument(); button.focus(); await userEvent.keyboard('{Enter}');
  expect(screen.getByLabelText('文本原文 guide').textContent).toBe(text); expect(container.querySelector('img')).toBeNull(); await userEvent.keyboard(' '); expect(button).toHaveAttribute('aria-expanded', 'false');
});
it('expand and collapse all affect nested objects, arrays and long strings without changing values', () => {
  const text = 'nested\nactual text'; render(<PromptConfigJsonTree value={{ texts: { guide: text }, rows: [{ child: { value: 7 } }] }}/>);
  fireEvent.click(screen.getByRole('button', { name: '展开全部' })); expect(screen.getByLabelText('文本原文 guide').textContent).toBe(text); expect(screen.getByText('7')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '折叠全部' })); expect(screen.getByRole('button', { name: /配置.*对象/ })).toHaveAttribute('aria-expanded', 'false'); expect(screen.queryByText('7')).not.toBeInTheDocument(); expect(screen.queryByLabelText('文本原文 guide')).not.toBeInTheDocument();
});
