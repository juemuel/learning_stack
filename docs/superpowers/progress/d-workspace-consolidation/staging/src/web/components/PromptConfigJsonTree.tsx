import { useId, useState } from 'react';
type Path = Array<string | number>;
type NodeProps = { value: unknown; path: Path; label: string; prefix: string; expanded: (path: Path) => boolean; toggle: (path: Path) => void };
const pathKey = (path: Path) => JSON.stringify(path);
function JsonTreeNode({ value, path, label, prefix, expanded, toggle }: NodeProps) {
  const compound = value !== null && typeof value === 'object', longString = typeof value === 'string' && (value.length > 120 || value.includes('\n'));
  if (compound || longString) {
    const open = expanded(path), childrenId = `${prefix}-${encodeURIComponent(pathKey(path))}`;
    const entries = compound ? Array.isArray(value) ? value.map((child, index) => [index, child] as const) : Object.entries(value) : [];
    const type = compound ? Array.isArray(value) ? '数组' : '对象' : '字符串';
    const count = compound ? `${entries.length} 项` : `${[...value as string].length} 字符`;
    return <li className="prompt-json-branch"><button type="button" className="prompt-json-toggle" aria-label={`${label}：${type} · ${count}`} aria-expanded={open} aria-controls={open ? childrenId : undefined} onClick={() => toggle(path)}><span aria-hidden="true">{open ? '▾' : '▸'}</span><span className="prompt-json-key">{label}</span><span className="prompt-json-type">{type} · {count}</span></button>
      {longString && !open && <span className="prompt-json-string-summary">{(value as string).replace(/\n/g, ' ↵ ').slice(0, 90)}{(value as string).length > 90 ? '…' : ''}</span>}
      {open && (compound ? <ul id={childrenId} className="prompt-json-children">{entries.map(([key, child]) => <JsonTreeNode key={pathKey([...path, key])} value={child} path={[...path, key]} label={typeof key === 'number' ? `[${key}]` : key} prefix={prefix} expanded={expanded} toggle={toggle}/>)}</ul> : <pre id={childrenId} className="prompt-json-string" aria-label={`文本原文 ${label}`}>{value as string}</pre>)}
    </li>;
  }
  return <li className="prompt-json-leaf"><span className="prompt-json-key">{label}：</span><span className={`prompt-json-value prompt-json-${value === null ? 'null' : typeof value}`}>{typeof value === 'string' ? JSON.stringify(value) : String(value)}</span></li>;
}
/** Read-only JSON rendering. Encoded array paths keep literal dotted keys distinct. */
export function PromptConfigJsonTree({ value }: { value: unknown }) {
  const prefix = useId();
  const [mode, setMode] = useState<'default' | 'all' | 'none'>('default');
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const expanded = (path: Path) => overrides[pathKey(path)] ?? (mode === 'all' || mode === 'default' && (path.length === 0 || path.length === 1 && path[0] === 'texts'));
  const toggle = (path: Path) => { const next = !expanded(path); setOverrides(previous => ({ ...previous, [pathKey(path)]: next })); };
  return <div role="region" aria-label="配置树形视图" className="prompt-config-tree">
    <div className="prompt-json-tree-toolbar"><button type="button" className="button secondary" onClick={() => { setMode('all'); setOverrides({}); }}>展开全部</button><button type="button" className="button secondary" onClick={() => { setMode('none'); setOverrides({}); }}>折叠全部</button></div>
    <ul className="prompt-json-root"><JsonTreeNode value={value} path={[]} label="配置" prefix={prefix} expanded={expanded} toggle={toggle}/></ul>
  </div>;
}
