// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PromptFlowExecutionCanvas } from '../../src/web/components/PromptFlowExecutionCanvas.js';
import { preview, run } from './flow-test-fixtures.js';
afterEach(cleanup);
it('business projection keeps technical checks below seven main stages and selects the real failed member', () => {
  const choose = vi.fn(), failed = run('failed-business', 'failed'); failed.steps[16]!.status = 'failed'; failed.error = { code: 'DIAGNOSTIC', stepId: failed.steps[16]!.stepId, message: 'actual failed draft check' };
  const { container } = render(<PromptFlowExecutionCanvas steps={preview.steps} edges={preview.edges} run={failed} selected={null} onSelect={choose}/>);
  expect(container.querySelectorAll('.flow-canvas-node')).toHaveLength(7);
  expect(screen.getByRole('button', { name: '活动起草' })).toHaveTextContent('失败');
  expect(screen.queryByRole('button', { name: /质量门|draft-diagnostics|outline-input-transfer/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '活动起草' })); expect(choose).toHaveBeenCalledWith('draft-diagnostics');
  expect(screen.getByRole('button', { name: '题目复核' })).toHaveTextContent('跳过');
});
it('B1: following actual progression pauses on manual pan and never changes selection', () => {
  const choose = vi.fn(), first = run('flow-follow', 'running'), next = structuredClone(first); next.activeStepId = next.steps[14]!.stepId;
  const props = { steps: preview.steps, edges: preview.edges, selected: 'outline-input-transfer', onSelect: choose };
  const { rerender } = render(<PromptFlowExecutionCanvas {...props} run={first}/>); const layer = screen.getByTestId('flow-canvas-layer'), before = layer.getAttribute('data-pan-x');
  rerender(<PromptFlowExecutionCanvas {...props} run={next}/>); expect(layer.getAttribute('data-pan-x')).not.toBe(before);
  fireEvent.keyDown(screen.getByRole('region', { name: '流程执行无限画布' }), { key: 'ArrowLeft' }); expect(screen.getByLabelText('跟随当前步骤')).not.toBeChecked(); const manual = layer.getAttribute('data-pan-x');
  rerender(<PromptFlowExecutionCanvas {...props} run={first}/>); expect(layer.getAttribute('data-pan-x')).toBe(manual);
  fireEvent.click(screen.getByLabelText('跟随当前步骤')); expect(screen.getByLabelText('跟随当前步骤')).toBeChecked(); expect(layer.getAttribute('data-pan-x')).not.toBe(manual); expect(choose).not.toHaveBeenCalled();
});
it('only actual business activity and cross-stage server edge animate; read interruption stops both', () => { const r = run('flow-1', 'running'); const { container, rerender } = render(<PromptFlowExecutionCanvas steps={preview.steps} edges={preview.edges} run={r} selected={null} onSelect={vi.fn()} readInterrupted={false}/>); expect(container.querySelectorAll('.flow-node-active')).toHaveLength(1); expect(container.querySelectorAll('.flow-edge-active')).toHaveLength(0); r.activeStepId = r.steps[3]!.stepId; r.activeEdgeId = preview.edges[2]!.edgeId; rerender(<PromptFlowExecutionCanvas steps={preview.steps} edges={preview.edges} run={r} selected={null} onSelect={vi.fn()}/>); expect(container.querySelectorAll('.flow-edge-active')).toHaveLength(1); rerender(<PromptFlowExecutionCanvas steps={preview.steps} edges={preview.edges} run={r} selected={null} onSelect={vi.fn()} readInterrupted/>); expect(container.querySelector('.flow-node-active')).toBeNull(); expect(container.querySelector('.flow-edge-active')).toBeNull(); });
it('business selection passes an actual member identity and skipped assessment remains visible', () => { const choose = vi.fn(); render(<PromptFlowExecutionCanvas steps={preview.steps} edges={preview.edges} run={run()} selected={null} onSelect={choose}/>); fireEvent.click(screen.getByRole('button', { name: '课程大纲' })); expect(choose).toHaveBeenCalledWith('ai:course-outline'); expect(screen.getByRole('button', { name: '题目复核' })).toHaveTextContent('跳过'); });
it('keyboard pan and anchored zoom work on the flow graph', () => { render(<PromptFlowExecutionCanvas steps={preview.steps} edges={preview.edges} run={null} selected={null} onSelect={vi.fn()}/>); const layer = screen.getByTestId('flow-canvas-layer'); const before = Number(layer.getAttribute('data-pan-x')); fireEvent.keyDown(screen.getByRole('region', { name: '流程执行无限画布' }), { key: 'ArrowLeft' }); expect(Number(layer.getAttribute('data-pan-x'))).toBe(before + 50); const zoom = Number(layer.getAttribute('data-zoom')); fireEvent.click(screen.getByRole('button', { name: '放大流程画布' })); expect(Number(layer.getAttribute('data-zoom'))).toBeGreaterThan(zoom); });
it('B1: locating a later active step moves only the camera at readable zoom', () => {
  const choose = vi.fn(), r = run('flow-current', 'running'); r.activeStepId = r.steps[14]!.stepId; r.activeEdgeId = preview.edges[13]!.edgeId;
  render(<PromptFlowExecutionCanvas steps={preview.steps} edges={preview.edges} run={r} selected="outline-input-transfer" onSelect={choose}/>);
  fireEvent.click(screen.getByRole('button', { name: '适应流程全图' })); const layer = screen.getByTestId('flow-canvas-layer'), before = layer.getAttribute('data-pan-y');
  fireEvent.click(screen.getByRole('button', { name: '定位当前步骤' })); expect(layer.getAttribute('data-pan-y')).not.toBe(before); expect(Number(layer.getAttribute('data-zoom'))).toBeGreaterThanOrEqual(0.6); expect(choose).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '课程大纲' })).toHaveAttribute('aria-pressed', 'true');
});
