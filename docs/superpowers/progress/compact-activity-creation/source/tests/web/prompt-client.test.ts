import { afterEach, expect, it, vi } from 'vitest';
import { createPromptClient } from '../../src/web/api/prompt-client.js';
afterEach(()=>vi.unstubAllGlobals());
it('invalid successful JSON is rejected instead of being cast as a workspace',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json({})));await expect(createPromptClient().workspace()).rejects.toThrow(/无效/);});
it('preview sends explicit working input to preview endpoint, never trials',async()=>{const fetcher=vi.fn(async()=>Response.json({nodeId:'course-contract',bundleHash:'hash',request:{system:'s',user:'u'},contextSource:'example',warnings:[]}));vi.stubGlobal('fetch',fetcher);const input={nodeId:'course-contract' as const,bundle:{schemaVersion:1 as const,baseProfile:'accepted' as const,texts:{style:'test'}}};await createPromptClient().preview(input);expect(fetcher).toHaveBeenCalledWith('/api/prompt-workbench/preview',expect.objectContaining({method:'POST',body:JSON.stringify(input)}));expect(fetcher).toHaveBeenCalledTimes(1);});
it('server errors retain actionable message and status',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json({code:'PROMPT_CONFLICT',message:'配置已变化'},{status:409})));await expect(createPromptClient().activate({expectedDraftRevisionId:'draft',expectedActiveRevisionId:'active'})).rejects.toMatchObject({status:409,message:'配置已变化'});});

it.each([
  ['saveDraft', '/draft', 'PUT', { expectedDraftRevisionId: null, bundle: { schemaVersion: 1, baseProfile: 'accepted', texts: {} } }],
  ['activate', '/activate', 'POST', { expectedDraftRevisionId: 'draft', expectedActiveRevisionId: 'active' }],
  ['restore', '/restore', 'POST', { expectedDraftRevisionId: 'draft', revisionId: 'builtin-default' }]
] as const)('%s sends the exact protected management input', async (method, path, httpMethod, input) => {
  const fetcher = vi.fn(async () => Response.json({ message: 'expected rejection' }, { status: 400 }));
  vi.stubGlobal('fetch', fetcher);
  const c = createPromptClient();
  if (method === 'saveDraft') await expect(c.saveDraft(input)).rejects.toThrow('expected rejection');
  if (method === 'activate') await expect(c.activate(input)).rejects.toThrow('expected rejection');
  if (method === 'restore') await expect(c.restore(input)).rejects.toThrow('expected rejection');
  expect(fetcher).toHaveBeenCalledWith(`/api/prompt-workbench${path}`, expect.objectContaining({ method: httpMethod, body: JSON.stringify(input) }));
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('trial lookup encodes its identifier and only GETs', async () => {
  const fetcher = vi.fn(async () => Response.json(null)); vi.stubGlobal('fetch', fetcher);
  await expect(createPromptClient().getTrial('trial/id')).rejects.toThrow(/无效/);
  expect(fetcher).toHaveBeenCalledWith('/api/prompt-workbench/trials/trial%2Fid', expect.objectContaining({ method: 'GET' }));
});

it('workspace client keeps the optional compact layout on all revisions',async()=>{
 const bundle={schemaVersion:1,baseProfile:'accepted',texts:{guide:'full'},requestLayout:'compact-v1'};const revision={revisionId:'r',bundleHash:'h',bundle};
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({nodes:['course-contract','learning-design','course-outline','version-content','activity-plan','activity-draft','activity-editor','activity-assessment','answer-judge'].map(id=>({id,title:id,purpose:'p',condition:'c',inputSources:[],outputDescription:'o',retryDescription:'r',exampleContext:{}})),edges:[],parts:[],defaults:revision,active:revision,draft:revision,history:[],provider:{configured:true,model:'test'}})));
 const ws=await createPromptClient().workspace();expect(ws.draft!.bundle.requestLayout).toBe('compact-v1');expect(ws.active.bundle.requestLayout).toBe('compact-v1');
});

