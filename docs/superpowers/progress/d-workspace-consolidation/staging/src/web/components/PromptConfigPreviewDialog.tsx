import type { PromptBundle, PromptRevision } from '../../shared/prompt-contracts.js';
import { useId, useRef, useState } from 'react';
import { PromptConfigJsonTree } from './PromptConfigJsonTree.js';
type Source = 'working' | 'active' | 'draft';
export function PromptConfigPreviewDialog({ working, active, draft, dirty }: { working: PromptBundle; active: PromptRevision; draft: PromptRevision | null; dirty: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null), opener = useRef<HTMLButtonElement>(null), closeButton = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [source, setSource] = useState<Source>('working');
  const [view, setView] = useState<'tree' | 'raw'>('tree');
  const [session, setSession] = useState(0);
  const savedWorking = !dirty ? [draft, active].find(item => item && JSON.stringify(item.bundle) === JSON.stringify(working)) : null;
  const revision = source === 'active' ? active : source === 'draft' ? draft : savedWorking;
  const bundle = source === 'working' ? working : revision?.bundle;
  const close = () => dialog.current?.close();
  return <>
    <button type="button" className="button secondary" ref={opener} onClick={() => { if (!dialog.current || dialog.current.open) return; setSource('working'); setView('tree'); setSession(previous => previous + 1); dialog.current.showModal(); closeButton.current?.focus(); }}>预览配置文件</button>
    <dialog ref={dialog} className="prompt-config-dialog" aria-labelledby={titleId} aria-modal="true" onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }} onClose={() => { if (opener.current?.isConnected) opener.current.focus(); }} onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}>
      <header className="prompt-config-dialog-header"><h2 id={titleId}>配置文件预览</h2><button type="button" className="button secondary" ref={closeButton} onClick={close}>关闭配置预览</button></header>
      <div className="prompt-config-dialog-info">
        <div className="prompt-config-dialog-controls"><label className="prompt-config-source">预览内容<select value={source} onChange={event => { setSource(event.target.value as Source); setView('tree'); setSession(previous => previous + 1); }}><option value="working">当前编辑</option><option value="active">当前生效</option><option value="draft" disabled={!draft}>已保存草稿{draft ? '' : '（暂无）'}</option></select></label>
          <div className="prompt-config-view-switch" role="group" aria-label="配置预览方式"><button type="button" className="button secondary" aria-pressed={view === 'tree'} onClick={() => setView('tree')}>树形视图</button><button type="button" className="button secondary" aria-pressed={view === 'raw'} onClick={() => setView('raw')}>原始 JSON</button></div>
        </div>
        <p className="prompt-config-preview-state">{source === 'working' && dirty ? '未保存编辑' : source === 'active' ? '当前生效' : source === 'draft' ? '已保存草稿' : '当前编辑'} · 只读预览，不保存或启用</p>
        <details key={`${source}:${session}`} className="prompt-config-version"><summary>版本信息</summary>{revision ? <dl className="prompt-config-dialog-metadata"><dt>版本 ID</dt><dd><code>{revision.revisionId}</code></dd><dt>配置 hash</dt><dd><code>{revision.bundleHash}</code></dd></dl> : <p>{source === 'working' && dirty ? '此编辑版本尚未保存，没有版本 ID / hash。' : source === 'draft' ? '暂无已保存草稿。' : '尚无与当前编辑完全一致的保存记录。'}</p>}</details>
      </div>
      {bundle && <div className="prompt-config-reading"><div hidden={view !== 'tree'}><PromptConfigJsonTree key={`${source}:${session}`} value={bundle}/></div><pre className="prompt-config-json" hidden={view !== 'raw'} aria-label="配置 JSON" tabIndex={0}>{JSON.stringify(bundle, null, 2)}</pre></div>}
    </dialog>
  </>;
}
