# 固定 D 工作区启动规范独立审阅

最终结论：**PASS，安装脚本两处反馈已修正并复审**。PowerShell 启动候选、工作区规范和测试本身审阅通过；不审阅本人 UI 候选。没有应用产品或规范，没有启动/停止服务，没有读取环境内容或调用 AI。

## 必须修正

1. `install-operations.mjs` 把 README-start 全文直接插入正式 README，其末尾“本段为 README 合入候选，建议追加……”候选免责声明也会被带入。AGENTS 候选免责声明已有摘除，README 也应摘除，正式文档只保留实际运行说明。
2. 新 target 的存在检查发生在 apply 前，实际 `fs.writeFile(item.target,item.after)` 默认覆盖。并发新文件在检查后出现仍会被覆盖，不能称为 new-file CAS。对 before===null 的目标使用创建时 `flag:'wx'` fail-closed；不得仅在前置阶段再检查一次存在。对已有 README/AGENTS 保持原 bytes 对照与保留逻辑。

两项已由父代理修正。复审实际 install-operations.mjs：README 读取后删除候选段落末句；每个实际 target 写前重查 current hash，before===null 使用 flag:'wx'，已有 target 使用原 hash 对照后写。新文件在检查后出现将 EEXIST fail-closed，不覆盖它。既有 README/AGENTS 的原 bytes 仍保留；正式原说明中不存在的候选免责声明不保留属于正确范围。脚本 `node --check` exit0。

## 已通过核查

- PowerShell 从自身 PSScriptRoot 算绝对 repo，并严格要求 D:/proj/learning_stack。历史/staging 副本在 .env/源加载前拒绝；任意 caller cwd 不改变 source/config/data 根。允许 Node 可执行文件 fallback 不构成 C 产品 source fallback。
- CheckOnly 只解析并输出路径/非秘密参数，代码在检查文件、Push-Location、环境 timeout 修改、build、进程启动之前 return。没有读取 .env、写配置、构建或启动操作。验证 Port/AiTimeout 参数在绑定阶段完成。
- 正常入口明确要求 D 的 package、env、start-cfa-learning.ts、tsx/Vite 及现有 D data/runtime 目录。缺文件抛错，不会从 C 找 source。默认 D cwd Vite build；失败不启动；D dist/web/index 缺失拒绝；用绝对 D tsx 和 D start entry/data/runtime/env/course/port 运行。
- 不根据端口停进程，没有 kill、删除、移动旧数据。Push-Location 后的 try/finally 同时恢复 timeout 环境变量和 cwd，build/start 抛错同样执行恢复。服务入口内部环境行为为既有脚本职责，不把 launcher 当作环境加载器。
- AGENTS 将 D 作为唯一 source/build/test 根，C 历史副本只读参考，保留数据/runtime/env。install 对已存在 AGENTS 保留全部原 bytes 再窄追加，摘候选注释；README 先要求当前 hash 等于统一 source-manifest 的 README afterHash，再保留原正文插入启动章节。目标路径约束在 D 下。
- Windows 五 case 测试会从 OS temp 调未来正式 D 路径，覆盖完整 CheckOnly 路径、显式选项、两个非法端口、拷贝副本拒绝。临时 cleanup 在 recursive rm 前检查解析后父目录等于 OS temp、basename 为专用 prefix，没有计算路径递归删除产品。
- 四份候选当前 SHA256 全部与 after 和 snapshot-manifest 一致，证据 operations-review-hashes.json。

## 独立执行

使用 D:/Dev/runtimes/node/current/node.exe 执行 `node --test operations-staging/candidate-checks.test.mjs`，**4/4 passed，exit0**，日志 operations-candidate-review.log。仅 PowerShell parser、非 canonical 副本与非法 Port 检查，无服务和环境加载。

尚未安装正式 D launcher，因此没有冒称五个真实路径 Vitest case 已通过；父代理统一合并后执行。未对 actual install --apply 或服务进行验证。最终是否已保留原 D 改动、是否可以从任意 cwd 真正 CheckOnly 及启动，应由合并后的测试/实页证据确认。
