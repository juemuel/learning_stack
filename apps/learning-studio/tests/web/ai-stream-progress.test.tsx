// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {cleanup,render,screen} from '@testing-library/react';
import {afterEach,it,expect} from 'vitest';
import {AIStreamProgressView} from '../../src/web/components/AIStreamProgressView.js';
afterEach(cleanup);
it('distinguishes reasoning-only progress from useful response content',()=>{
 const at='2026-10-13T10:53:33.000Z';
 const progress={startedAt:at,firstByteAt:at,lastDataAt:at,doneAt:null,bytesReceived:100,contentCharacters:0,reasoningCharacters:50,finishReason:null};
 const view=render(<AIStreamProgressView progress={progress}/>);
 expect(screen.getByText('正在返回推理，尚无正文')).toBeInTheDocument();
 expect(screen.getByText(/首包：18:53:33/)).toBeInTheDocument();
 view.rerender(<AIStreamProgressView progress={{...progress,contentCharacters:20}}/>);
 expect(screen.getByText('正在返回正文')).toBeInTheDocument();
});
