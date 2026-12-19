# 提示词工作台验收记录

日期：2026-10-09。源提交：138307c8；正式地址：http://127.0.0.1:4450/author/prompts。

## 审阅与软件回归

设计、计划、三个实现任务分别经独立代理审阅通过。whole-change-review.md 保留首次唯一 P2 阻断；最终工作台自定义上下文预检已修复，final-fix-review.md 为 Spec PASS / Quality PASS，无开放项。

final-fix-full-suite.log：完整 `pnpm exec vitest run --maxWorkers=2`，123 文件通过、1 文件既有跳过，1128 项通过、5 项既有跳过；focused 309 通过，应用与服务类型检查通过。完整网页/服务构建和异工作目录编译资产验证已通过；最终修复后再次 build:server exit0。此前默认高并发回归的失败日志保留，未将其称为通过。

## 真实网页操作

4451 使用明确标识 recording-ui-acceptance 的隔离网关，正式课程生成器全部关闭；该输出仅验证功能，不作 AI 教学证明。

- 九节点、分支条件、输入/输出、重试策略及只读结构在页面展示。
- 编辑简答节点后启用按钮被禁用；切换教学编辑再用 Enter 返回，文本保留。
- 预览、保存、启用、恢复均不调用网关。保存后再显式启用生效。
- 恢复 development 只改变草稿，原 active 保持；恢复 accepted 再启用成功。
- 自定义空对象返回具体 context.prompt/answer/acceptedValues 字段路径。
- 显式试跑调用计数为1；刷新 URL 回看同 trial 后仍为1。
- 桌面1280px：双列287.203px/662.781px，document scrollWidth1265；手机390px：单列347px，scrollWidth375。均未超过窗口宽度。截图 desktop.png/mobile.png 已查看，临时尺寸已恢复。
- 工作台浏览器 error 日志为空；页面导航到4450后正常读取正式配置，当前活动起草可编辑。

## 一次真实 AI 演示

4452 使用系统原有 provider/model，课程生成器全部关闭，仅选 answer-judge 原创复利示例。编辑 system 指导要求 feedback 以「原创演示：」开头，预览确认实际请求后只点击一次真实试跑。没有发送正式教材、真实学员作答，未新增中间转发。

trial：trial-bbf516b5-76b5-4e2c-bb53-d781559e85df；model：dots3-note-prev；30784ms；succeeded / shape-passed。原文确实含要求前缀，见 real-trial-raw.txt 与 real-trial.png；real-trial.json 为完整原始存储记录，原文 SHA256 校验一致。

配置 hash：04918e78c52e98adf2a3f90d3c6450418cb1d5dbd6ea3b5cd4b17f118c4c2891。

请求 hash：c05113ecec2965664b263943f10a2d13d71f50105ebaa1bfe67a03646bfb707a。

响应 hash：c00ff6dc24702ba1747a012cec0ac2c2d056fc88ab238fd34d103086053c67d4。

该证据证明编辑→实际请求→真实模型输出生效；单节点格式通过不表示整个课程教学质量已达到原 HTML。

## 正式服务加载

重启前核对正式6个 jobs 全部 succeeded，原144文件 SHA 未变，精确核验 node.exe/start-cfa-learning.ts/cfa-adaptive/4450 进程后仅停止该进程，用原脚本/env/runtime/timeout360000启动新代码。

formal-after.json：九节点，accepted 生效 hash a8e58378066564619be3217d7c165c6d22d357e249db4d159b7dff1323bbf0a8，draft:null；原144文件改变0，当前总文件144，GET尚未建立配置文件。health、CFA版本总览、CFA已完成v1详情、中华术数已完成v1详情均200且响应哈希与加载前逐字一致。没有正式课程生成、答题或修改历史快照。

新网页构建验收中曾覆盖运行服务的旧哈希资源；已从已接受提交恢复旧 shell/assets，并把新资源隔离至 isolated-web，直到正式重启才切换。这段过程与恢复日志保留，未影响144课程文件。

分支保留 codex/adaptive-activity-learning，未合并或推送；运行服务依赖此工作树，不能归档。
