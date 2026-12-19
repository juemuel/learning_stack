// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PromptTrialProgress, type PromptTrialStatus } from '../../src/web/components/PromptTrialProgress.js';
afterEach(()=>{cleanup();vi.useRealTimers();});
it('running clock uses server startedAt, advances and freezes at authoritative terminal duration',()=>{
 vi.useFakeTimers();vi.setSystemTime(10000);
 const running:PromptTrialStatus={nodeId:'course-contract',phase:'running',label:'AI 生成中，等待模型返回',tone:'busy',active:true,startedAt:6000,durationMilliseconds:null};
 const {rerender}=render(<PromptTrialProgress status={running}/>);
 expect(screen.getByRole('timer')).toHaveTextContent('已等待 4.0 秒');
 act(()=>vi.advanceTimersByTime(2000));expect(screen.getByRole('timer')).toHaveTextContent('已等待 6.0 秒');
 rerender(<PromptTrialProgress status={{...running,active:false,phase:'succeeded',label:'已返回',tone:'success',durationMilliseconds:5123}}/>);
 expect(screen.getByRole('timer')).toHaveTextContent('耗时 5.12 秒');act(()=>vi.advanceTimersByTime(5000));expect(screen.getByRole('timer')).toHaveTextContent('耗时 5.12 秒');expect(vi.getTimerCount()).toBe(0);
});
it('unmounting an active progress clock cleans its timer',()=>{vi.useFakeTimers();const {unmount}=render(<PromptTrialProgress status={{nodeId:'activity-editor',phase:'submitting',label:'正在提交请求',tone:'busy',active:true,startedAt:Date.now(),durationMilliseconds:null}}/>);expect(vi.getTimerCount()).toBe(1);unmount();expect(vi.getTimerCount()).toBe(0);});
