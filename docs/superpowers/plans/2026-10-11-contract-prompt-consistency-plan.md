# 课程设计提示词一致性修复计划

依据：../specs/2026-10-11-contract-prompt-consistency-design.md

- [x] 子代理审阅设计及本计划，通过后执行。
- [x] 保存原失败 snapshot、课程设计原响应与 gate 输入；只读重放原错误。
- [x] 生成仅修改 course-contract.system.guidance 的候选配置；验证完整 schema/片段、请求规则、其他配置相等。
- [x] 子代理审阅候选配置，修订必须意见。
- [x] 通过已有工作台 API 对比版本并保存草稿，不激活未经教学验收的整份配置。
- [x] 用相同用户 seed、相同 transfer 和模型发起真实新流程，读取课程设计与最终实际结果。后续发现问题后继承真实上游分段继续，未宣称一次全程通过。
- [x] 保存可核验记录及结论，提供用户可直接打开的验收链接。明确其余阶段或内容是否仍有问题。

最初的提示词配置修订无需重启；后续明确禁止用途的排除项误报涉及共用gate代码，已另经设计/测试/审阅并重启服务。详见 progress/contract-prompt-consistency/acceptance-report.md。
