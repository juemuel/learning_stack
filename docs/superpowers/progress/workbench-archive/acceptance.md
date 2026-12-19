# 工作台归档验收

2026-10-12：已实现、独立代码审阅PASS并部署4450，真实归档/刷新/恢复操作通过，最终独立证据审阅final-review.md PASS，可验收。

入口：AI提示词→记录与课程→创作记录。默认“未归档”；每条终态记录可“归档”，范围可切“已归档”或“全部记录”，已归档卡片可“恢复”。归档不删除或搬运原flow、raw、教材、发布课程、origin或进度。queued/running/unavailable记录禁用操作，损坏metadata显示未知、不可覆写。暂不提供批量归档。

Design/Plan独立PASS；前后端联合审阅code-review.md PASS。作者后端56/56、前端81/81；独立后端14/14、前端17/17；root两端tsc exit0、Vite build exit0，既有>500kB提示保留。before/after/diff、manifest及RED/初版失败/最终GREEN均保留；初版backend test缺trusted source修fixture，不放宽publisher。

实际源码C附属工作副本：共享DTO可选兼容旧fixture，真实server完整返回archived/archivedAt；独立store严格schema/路径、同path跨实例协调读写、atomicPromptWrite；list scope参与cursor与全量筛选，origin/publications不受archive隐藏；web仅Library/client，不改Panel/CSS或prompt。没有伪造Git提交。

部署：原launcher62624/child16264准确验证，全部flow/jobs终态，资源逐SHA核对；新launcher47220，4450实际index-DOqHTBRD.js/index-FH5mhTVf.css。运行路径/环境/真实AI设置不变，没有本轮AI或新发布。

真实UI目标flow-a01f3858-dd5e-4f8a-95dc-a23f4aa022f2，原failed，原2calls保持。打开该主区，在搜索记录中定位它，再按归档。默认查询active返回0，archived返回true及实际ISO日期，ui-archived-active.txt证明当前主区仍是原a01且列表暂无；ui-archived-scope.txt显示恢复按钮。重新加载页面后选择已归档，ui-reloaded-archived.txt仍有该记录及恢复入口。点击恢复，ui-restored-archived.txt为空，切未归档，ui-restored-active.txt再次可归档，主区保持同记录。最后返回296已发布样本，ui-final.txt及截图检查新控件复用既有样式。

全runtime基线1871文件SHA：部署前zero diff；实际归档后及恢复后均changed=[]，只新增prompt-workbench/library-archive/flow-a01f3858-dd5e-4f8a-95dc-a23f4aa022f2.json。最终该独立文件archived:false、archivedAt:null，测试记录已恢复，不替用户永久隐藏历史。runtime-archived/restored-diff.json保存全量保护证据。正式课程wcb98d2e1941a6ddf9 origin仍指296且课程入口可见。GET无归档写入，刷新从真实server加载；新store实例持久性由独立14专项验证，不把实际浏览器刷新说成另一次进程重启。

原prompt frozen/active/draft、学习教材/状态和所有失败产物不变。归档只负责列表整理，不能删除损坏记录或改写教学结果；corrupt需要显式排查，不自动修复。跨store协调范围是同Node进程，不承诺多进程文件锁。
