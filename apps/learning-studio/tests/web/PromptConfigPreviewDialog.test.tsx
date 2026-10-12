// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { PromptConfigPreviewDialog } from '../../src/web/components/PromptConfigPreviewDialog.js';
import { installDialogTestShim } from './dialog-test-shim.js';
const active = { revisionId: 'active-1', bundleHash: 'active-hash', bundle: { schemaVersion: 1 as const, baseProfile: 'accepted' as const, texts: { guidance: 'active text' } } };
const draft = { revisionId: 'draft-2', bundleHash: 'draft-hash', bundle: { schemaVersion: 1 as const, baseProfile: 'development' as const, texts: { guidance: 'saved draft text' } } };
const working = { ...draft.bundle, texts: { guidance: 'unsaved working text\n长 JSON 原文' } };
let restore: () => void;
beforeEach(() => { restore = installDialogTestShim(); }); afterEach(() => { cleanup(); restore(); });
it('configuration tree is the default view and resets expansion on source changes and reopening', () => {
  render(<PromptConfigPreviewDialog working={working} active={active} draft={draft} dirty/>); const trigger = screen.getByRole('button', { name: '预览配置文件' }); fireEvent.click(trigger);
  expect(screen.getByRole('region', { name: '配置树形视图' })).toBeInTheDocument(); expect(screen.getByRole('button', { name: /texts.*对象/ })).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(screen.getByRole('button', { name: '折叠全部' })); expect(screen.getByRole('button', { name: /配置.*对象/ })).toHaveAttribute('aria-expanded', 'false');
  fireEvent.change(screen.getByLabelText('预览内容'), { target: { value: 'active' } }); expect(screen.getByRole('button', { name: /texts.*对象/ })).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(screen.getByRole('button', { name: '原始 JSON' })); expect(screen.getByLabelText('配置 JSON').textContent).toBe(JSON.stringify(active.bundle, null, 2));
  fireEvent.click(screen.getByRole('button', { name: '关闭配置预览' })); fireEvent.click(trigger); expect(screen.getByRole('button', { name: '树形视图' })).toHaveAttribute('aria-pressed', 'true'); expect(screen.getByRole('button', { name: /texts.*对象/ })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('版本信息').closest('details')).not.toHaveAttribute('open');
});
it('configuration preview renders exact dirty JSON and independent revision metadata for each source', () => {
  render(<PromptConfigPreviewDialog working={working} active={active} draft={draft} dirty/>); fireEvent.click(screen.getByRole('button', { name: '预览配置文件' })); const modal = within(screen.getByRole('dialog', { name: '配置文件预览' }));
  fireEvent.click(modal.getByRole('button', { name: '原始 JSON' })); expect(modal.getByLabelText('配置 JSON').textContent).toBe(JSON.stringify(working, null, 2)); expect(modal.getByText(/未保存编辑/)).toBeInTheDocument(); expect(modal.queryByText('draft-hash')).toBeNull();
  fireEvent.change(modal.getByLabelText('预览内容'), { target: { value: 'active' } }); fireEvent.click(modal.getByRole('button', { name: '原始 JSON' })); fireEvent.click(modal.getByText('版本信息')); expect(JSON.parse(modal.getByLabelText('配置 JSON').textContent!)).toEqual(active.bundle); expect(modal.getByText('active-hash')).toBeInTheDocument();
  fireEvent.change(modal.getByLabelText('预览内容'), { target: { value: 'draft' } }); fireEvent.click(modal.getByRole('button', { name: '原始 JSON' })); fireEvent.click(modal.getByText('版本信息')); expect(JSON.parse(modal.getByLabelText('配置 JSON').textContent!)).toEqual(draft.bundle); expect(modal.getByText('draft-2')).toBeInTheDocument();
});
it('configuration preview disables an absent draft and resets to working on reopen', () => {
  render(<PromptConfigPreviewDialog working={working} active={active} draft={null} dirty/>); const trigger = screen.getByRole('button', { name: '预览配置文件' }); fireEvent.click(trigger);
  expect(screen.getByRole('option', { name: /已保存草稿/ })).toBeDisabled(); fireEvent.change(screen.getByLabelText('预览内容'), { target: { value: 'active' } }); fireEvent.click(screen.getByRole('button', { name: '关闭配置预览' })); expect(trigger).toHaveFocus();
  fireEvent.click(trigger); expect(screen.getByLabelText('预览内容')).toHaveValue('working'); fireEvent.click(screen.getByRole('button', { name: '原始 JSON' })); expect(JSON.parse(screen.getByLabelText('配置 JSON').textContent!)).toEqual(working);
});
it('configuration native cancel closes and restores opener focus without bubbling Escape', () => {
  let parentKeys = 0; render(<div onKeyDown={() => { parentKeys++; }}><PromptConfigPreviewDialog working={working} active={active} draft={draft} dirty/></div>); const trigger = screen.getByRole('button', { name: '预览配置文件' }); fireEvent.click(trigger); const dialog = screen.getByRole('dialog', { name: '配置文件预览' });
  expect(screen.getByRole('button', { name: '关闭配置预览' })).toHaveFocus(); fireEvent.keyDown(dialog, { key: 'Escape' }); expect(parentKeys).toBe(0);
  fireEvent(dialog, new Event('cancel', { cancelable: true })); expect(dialog).not.toHaveAttribute('open'); expect(trigger).toHaveFocus();
});
