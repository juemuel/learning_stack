# 必做绑定与题型：追加提示词审阅

**PASS。** 可将 `editor-binding-adjustment.txt` 追加到未启用试验编辑指导，保持原规则；无须改 gate、schema 或原响应。

文本 SHA256：**940100943B25A2258068E9B4ECDCC70060473F4E6710B08B3B28EDEC5ECC2824**。

独立核对第三轮 flow **flow-94d94e1b-ed0c-4813-8db9-cab0c4c96863**：5 次调用、348.328 秒，最终 gate failed。实际 editor raw 将 slot0-q2（self-check）绑定为 required:true，错误信息明确拒绝该绑定。原冻结上下文允许 single-choice、short-answer、self-check，所以存在不超题型范围的修复路径，无须新增题型。

`src/shared/version-contracts.ts:282` 的一致性检查拒绝 required binding 引用非规则判定题。追加段将必做题限定为 single-choice/multiple-choice/short-answer，且进一步要求从冻结允许题型中选择；self-check/recall-prompt 只能作为非必做补充，与现行政策一致。它没有授权在本次未允许 multiple-choice 时使用该题型。

仅把自检改 required:false 未必能兑现检测目标，因此文本同时要求保留真实必做检测并同步题干、答案、绑定和 completionRule，是合理的。不得通过降级全部检测为自检、删除证据或新增评分字段来换取 gate 通过。原正文和题目若有实际缺项仍需按既有教学要求修复，完整 JSON/ID 引用保持一致。

本次 PASS 只确认追加指导与真实契约兼容。修复后必须核查实际题目可判性、绑定集合、完成规则与目标检测；不能依据单个 gate 成功宣称掌握或完整课程成功。旧失败与新后半段试跑分开记录。

审阅仅只读真实文件及现行逻辑并写报告，未改源码/配置、服务或 AI。
