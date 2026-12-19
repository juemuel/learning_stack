# 大纲类型保留 guidance：有界调整审阅

**PASS。** 可将本段追加到工作台 `course-outline.system.guidance` 的试验草稿，用于下一次显式运行冻结；无须放松校验或改变代码。此结论不代表重跑必然成功，也不批准启用正式 accepted 配置。

审阅文件 `outline-working-guidance.txt` 的 SHA256 为 **F4CEF6714878A4B9E4A9379DFE73F6210CA2EF38E4C847FC6B7B1BF5789920D9**。独立比较确认其完整保留当前 accepted.json 中同名 guidance，唯一增加内容是末尾 JSON 值与类型保留说明。

首轮失败证据现归档于 `round-1-attempt-1/evidence.json`（审阅期间原 round-1 路径已改名）。真实 flow 为 **flow-63b3e1fd-bb06-4d23-8669-0f6c0f49c8ba**，状态 failed，actualAICalls=2，失败于 outline-check，后续活动步骤未执行。

从该 gate 的原始 input 独立核对：上游 contract 的 `contentPolicy.loadRules[0].target` 是字符串 **"1000"**，decoded teachingNorms.learningDesign 中对应值是数字 **1000**，maximum 均为数字 2000。仅在内存副本中把该 target 恢复为字符串后，两份契约的完整 JSON 相同；未改写任何证据文件。这与 `outline-differences.json` 的唯一差异一致。现有 `src/modules/syllabus/teaching-norms.ts:18` 要求 target 为字符串，`:19` 要求 maximum 为非负整数或 null。

追加说明要求复制上游值及类型，不把看似数字的 target 转成数字，并保留 maximum 的数字/null 类型；它强化了原有“原样内嵌契约”规则，与实际 schema 一致。没有要求硬编码 1000、修改用户需求、补造参考资料、降低校验标准或把失败标成成功。因此属于针对已观察错误的合理提示词试验，不掩盖真实错误。

后续证据应继续保留这次失败及旧 promptHash；新运行使用新的显式请求身份，记录试验草稿/冻结 promptHash，并保持正式 active accepted 与 transfer 配置不变。失败尝试与成功完整轮次须分别记账，不能用后续成功覆盖本次失败或声称首次即成功。两轮比较应披露这项提示词变化。

本审阅仅只读证据、原 guidance 与 schema，并写本报告；未保存草稿、启用配置、修改代码/校验、调用 AI 或重启服务。下一次模型是否正确保留类型、是否还有其他生成缺陷，以及最终教材质量，均需实际运行验证。
