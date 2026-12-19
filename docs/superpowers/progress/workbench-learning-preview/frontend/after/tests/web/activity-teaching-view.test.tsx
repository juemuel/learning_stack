// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import {ActivityTeachingView} from '../../src/web/components/ActivityTeachingView.js';
afterEach(cleanup);
it('shared renderer places anchored and end questions and only calls supplied callbacks',()=>{
 const onSubmit=vi.fn(),onAnswerChange=vi.fn();
 const activity:any={id:'a',contentBlocks:[{type:'prose',blockId:'body',paragraphs:['Actual teaching']}],questionBindings:[{bindingId:'b',questionId:'q',placement:{anchorBlockId:'body'},required:true,order:0},{bindingId:'s',questionId:'self',placement:'activity-end',required:false,order:1}]};
 render(<ActivityTeachingView activity={activity} questions={[{id:'q',type:'single-choice',prompt:'Question',choices:[{id:'yes',text:'Yes'}],knowledgePointIds:[],reviewable:true},{id:'self',type:'self-check',prompt:'Reflect',rubric:['Explain'],knowledgePointIds:[],reviewable:true}]} answers={{}} outcomes={{}} satisfiedBindings={new Set()} busyBindingId={null} onAnswerChange={onAnswerChange} onSubmit={onSubmit}/>);
 fireEvent.click(screen.getByRole('radio'));expect(onAnswerChange).toHaveBeenCalledWith('b','yes');fireEvent.click(screen.getByRole('button',{name:'提交答案'}));expect(onSubmit).toHaveBeenCalledWith('b');
 expect(screen.getByRole('complementary',{name:'活动检查点'})).toHaveTextContent('Reflect');expect(screen.getByText('Actual teaching')).toBeInTheDocument();
});
