// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PromptFlowCanvas } from '../../src/web/components/PromptFlowCanvas.js';
import type { PromptNodeDescriptor } from '../../src/shared/prompt-contracts.js';
const nodes:PromptNodeDescriptor[]=[{id:'course-contract',title:'课程设计',purpose:'设计课程',condition:'固定条件',inputSources:[],outputDescription:'JSON',retryDescription:'原有策略',exampleContext:{}},{id:'course-outline',title:'课程大纲',purpose:'展开',condition:'批准后',inputSources:[],outputDescription:'JSON',retryDescription:'原有策略',exampleContext:{}}];
afterEach(cleanup);
function pan(target:HTMLElement, from:[number,number], to:[number,number]){
  fireEvent(target,new MouseEvent('pointerdown',{bubbles:true,button:0,clientX:from[0],clientY:from[1]}));
  fireEvent(target,new MouseEvent('pointermove',{bubbles:true,clientX:to[0],clientY:to[1]}));
  fireEvent(target,new MouseEvent('pointerup',{bubbles:true,clientX:to[0],clientY:to[1]}));
}
it('dragging empty canvas pans without selecting or changing edges',()=>{const select=vi.fn();render(<PromptFlowCanvas nodes={nodes} edges={[{from:'course-contract',to:'course-outline',condition:'批准后'}]} selected={null} onSelect={select}/>);const canvas=screen.getByRole('region',{name:'AI 提示词无限画布'});const layer=screen.getByTestId('prompt-canvas-layer');const before=Number(layer.dataset.panX);pan(canvas,[10,20],[65,90]);expect(Number(layer.dataset.panX)).toBe(before+55);expect(select).not.toHaveBeenCalled();expect(screen.getAllByText('批准后').length).toBeGreaterThan(0);});
it('wheel zoom keeps the pointed world coordinate anchored; reset recenters',()=>{render(<PromptFlowCanvas nodes={nodes} edges={[]} selected={null} onSelect={vi.fn()}/>);const canvas=screen.getByRole('region',{name:'AI 提示词无限画布'});const layer=screen.getByTestId('prompt-canvas-layer');const before={x:Number(layer.dataset.panX),y:Number(layer.dataset.panY),z:Number(layer.dataset.zoom)};fireEvent.wheel(canvas,{clientX:130,clientY:90,deltaY:-100});const after={x:Number(layer.dataset.panX),y:Number(layer.dataset.panY),z:Number(layer.dataset.zoom)};expect(after.z).toBeGreaterThan(before.z);expect((130-after.x)/after.z).toBeCloseTo((130-before.x)/before.z);expect((90-after.y)/after.z).toBeCloseTo((90-before.y)/before.z);pan(canvas,[0,0],[800,900]);fireEvent.click(screen.getByRole('button',{name:'适应全图'}));expect(Number(layer.dataset.panX)).not.toBe(after.x+800);});
it('node click selects; a drag on the node cannot masquerade as a click',()=>{const select=vi.fn();render(<PromptFlowCanvas nodes={nodes} edges={[]} selected={null} onSelect={select}/>);const node=screen.getByRole('button',{name:'课程设计'});pan(node,[0,0],[90,100]);fireEvent.click(node);expect(select).not.toHaveBeenCalled();fireEvent.click(node);expect(select).toHaveBeenCalledWith('course-contract');});
