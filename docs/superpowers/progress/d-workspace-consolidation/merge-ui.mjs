import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import cp from 'node:child_process';
const c='C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio',d='D:/proj/learning_stack/apps/learning-studio',e='D:/proj/learning_stack/docs/superpowers/progress/d-workspace-consolidation';
const files=['src/web/pages/CourseDetailPage.tsx','src/web/styles.css','tests/web/course-detail-page.test.tsx'];
const read=p=>fs.readFileSync(p,'utf8');const write=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s);};
for(const f of files){for(const [label,root]of [['c',c],['d',d]])write(path.join(e,'ui-before',label,f),read(path.join(root,f)));}
const baselinePage='D:/proj/learning_stack/docs/superpowers/progress/workbench-visual-fix/after-1-CourseDetailPage.tsx',baselineCss='D:/proj/learning_stack/docs/superpowers/progress/workbench-visual-fix/after-1-styles.css';
write(path.join(e,'ui-before/visual-CourseDetailPage.tsx'),read(baselinePage));write(path.join(e,'ui-before/visual-styles.css'),read(baselineCss));
const gitHead=cp.execFileSync('git',['-c','safe.directory=D:/proj/learning_stack','-C','D:/proj/learning_stack','show','HEAD:apps/learning-studio/tests/web/course-detail-page.test.tsx'],{encoding:'utf8'});write(path.join(e,'ui-before/git-head-course-detail-page.test.tsx'),gitHead);
const norm=s=>s.replaceAll('\r\n','\n');
let page=norm(read(path.join(c,files[0]))),dPage=norm(read(path.join(d,files[0])));
const stateDelta=dPage.slice(dPage.indexOf('  // 版本记录筛选：'),dPage.indexOf('\n  useEffect'));
page=page.replace('  const [state, setState] = useState<DetailState>({ phase: "loading" });','  const [state, setState] = useState<DetailState>({ phase: "loading" });\n'+stateDelta);
const derivedDelta=dPage.slice(dPage.indexOf('  // —— 版本记录视图派生值'),dPage.indexOf('\n  return ('));
page=page.replace('  return (\n    <section className="course-detail-page">',derivedDelta+'\n  return (\n    <section className="course-detail-page">');
const routeDelta=dPage.slice(dPage.indexOf('          <section aria-labelledby="learnable-heading" className="version-route">'),dPage.indexOf('            <p className="muted">版本按顺序解锁'));
page=page.replace('          <section aria-labelledby="learnable-heading">\n            <h2 id="learnable-heading">版本路线</h2>\n',routeDelta);
page=page.replace('              {state.versions.map((version, index) => {','              {state.versions.map((version, index) => {\n                // 筛选态隐藏未完成记录；锁定判断继续使用完整版本顺序。\n                if (!effectiveShowAll && !version.completed) return null;');
write(path.join(e,'ui-staging',files[0]),page);
const cssDelta=norm(read(path.join(d,files[1]))).slice(norm(read(baselineCss)).length);
if(!cssDelta.includes('版本记录列表')||cssDelta.length<100)throw new Error('CSS baseline delta not found');
write(path.join(e,'ui-staging',files[1]),norm(read(path.join(c,files[1])))+cssDelta);
const cTests=norm(read(path.join(c,files[2]))),dTests=norm(read(path.join(d,files[2])));
let tests=dTests.replace('"/learn/courses/caifull123456789/versions/v1"','"/learn/courses/caifull123456789/versions/v1/details"')+'\n'+cTests.slice(cTests.indexOf('const importedLegacy'));
tests=tests.replace('    expect(screen.getByText("完成 v2 后解锁")).toBeInTheDocument();\n    expect(screen.getByRole("link", { name: /打开旧版学习页/ }))','    expect(screen.queryByText("完成 v2 后解锁")).not.toBeInTheDocument();\n    fireEvent.click(screen.getByRole("button", { name: "全部" }));\n    expect(screen.getByText("完成 v2 后解锁")).toBeInTheDocument();\n    expect(screen.getByRole("link", { name: /打开旧版学习页/ }))');
tests=tests.replace('name: "Quantitative Methods"','name: /Quantitative Methods/');
tests=tests.replace('    expect(await screen.findByText("完成 v1 后解锁")).toBeInTheDocument(); // v2','    expect(await screen.findByText("完成 v1 后解锁")).toBeInTheDocument(); // v2\n    expect(screen.getByRole("button", {name:"全部"})).toHaveAttribute("aria-pressed", "true");\n    expect(screen.queryByText("继续学习")).not.toBeInTheDocument();');
tests+=`
describe("继续学习与记录筛选边界", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  it("继续学习只指向首个未完成版本，不跳过未ready版本追逐后续已生成内容", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url=String(input);
      if(url.endsWith("/syllabus")) return json({title:"依序学习",current:null});
      if(url.endsWith("/versions")) return json({versions:[
        {blueprintId:"v1",title:"已完成基础",completed:true,hasSnapshot:true},
        {blueprintId:"v2",title:"等待生成的当前版本",completed:false,hasSnapshot:false,ready:false,generationStatus:"running"},
        {blueprintId:"v3",title:"已预生成但仍锁定",completed:false,hasSnapshot:true,ready:true}
      ]});
      return json({code:"NOT_FOUND"},404);
    }));
    renderPage("continue-order");
    const continuation=await screen.findByRole("link",{name:/等待生成的当前版本/});
    expect(continuation).toHaveAttribute("href","/learn/courses/continue-order/versions/v2");
    expect(screen.queryByRole("link",{name:/已预生成但仍锁定/})).not.toBeInTheDocument();
    expect(screen.getByRole("link",{name:"已完成基础"})).toHaveAttribute("href","/learn/courses/continue-order/versions/v1/details");
    fireEvent.click(screen.getByRole("button",{name:"全部"}));
    expect(screen.queryByText("继续学习")).not.toBeInTheDocument();
    expect(screen.getByText("完成 v2 后解锁")).toBeInTheDocument();
    expect(screen.queryByRole("link",{name:/已预生成但仍锁定/})).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"已完成"}));
    expect(screen.getByText("继续学习")).toBeInTheDocument();
  });
});
`;
write(path.join(e,'ui-staging',files[2]),tests);
const hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
write(path.join(e,'ui-hashes.json'),JSON.stringify(files.map(file=>({file,c:hash(path.join(c,file)),d:hash(path.join(d,file)),staged:hash(path.join(e,'ui-staging',file))})),null,2));
