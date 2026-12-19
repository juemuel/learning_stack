# 第三轮第四候选及精简指导实验审阅

**候选 scope PASS；内容 NOTPASS。精简 guidance 有界实验 PASS。**

候选 flow `flow-f50b1143-a6f6-4bfe-8096-b52951d65ba2`，归档 round-3-attempt-4，1 次 editor 调用、72.354 秒，结构 gate passed，semantic not-run。activity-final-gate.json SHA256 为 `ff1cee1b2b38eded80541eb7fc99bcc34559a7514a4542f16d5c1ae259f7765a`。仅第一活动后半段续跑，不是课程重新全流程或整课完成。

已独立读取实际 output 和实际 editor request。当前 8 blocks、2 道 required single-choice；此前新增完整示范又不在输出内，明确虚构标记丢失。q1 仍保留原题干/选项组合：中期项目进度并不能排除周/月汇报，反馈还直接说“因此项目汇报更合适”。新 q2 问通常不包含哪个基本部分，把“目标”判错：正文的四项组织表只说明一种结构，不能推出目标通常不被包含；背景本就解释上下文和目的，题干也未限定仅比较该表的四个一级标题。其错误反馈直接点出答案。因此合法题型绑定和结构通过仍未解决教学与测量有效性。

接口/拼接核对：源码 `apps/learning-studio/src/modules/prompts/adaptive-request-layouts.ts:82` 将 editor.system.guidance 直接编为 system，将 context、originalRequest、draft、repairPriorities 编为 user。实际 request 确以本轮 rebuild-mode 开头；实际 user.context 与 originalRequest.user 解析后相同，user.draft 与实际 input.draft 相同，repairPriorities 两项存在，原请求 system 仍完整。未发现本地指导被后续拼接覆盖或丢弃的证据。不能从重复产物推断缓存，也不能确证一定由长提示词或 draft 锚定导致。原指导中“尽量保留正确内容/仅为实际错误修改”和新重编方式有侧重点差异，但原指导也授权实质改写，并不存在足以证明必须保留错误题壳的明确约束。

**已逐字读取 editor-compact-guidance.txt，认可作为最后一次有界同节点实验。** 该文本保留三处原 fragment：activity-editor.system.schema.1、shared.symbolic-checklist.guidance、shared.payload.schema。它明确冻结原请求/context、当前身份/范围/章节/负荷/允许题型/必测能力，保留全部原输出规则、历史/证据/来源边界与合法引用，完整返回四字段 payload；不增加评分字段、特定课程答案，不修改 gate。数值部分仍要求适用条件及独立复算，概念部分不强加金融格式。重写检查题不等于降低冻结能力，仍要求当前范围示范、新情境及独立逐项求解。

本次允许的变化仅为实验 draft 的 activity-editor.system.guidance 完整替换；三片段与其他节点/保护文本、原 actual input / originalRequest / draft 均保持。通过 UI 保存但不启用正式 active，仍由用户显式运行。保存后须核对只有该 guidance 改动，保护占位解析后仍在实际请求中；原长指导从该 editable 字段删除不等于修改冻结 originalRequest，其原始规则仍必须服从。字符数不是通过标准，约束完整性与真实产物才是。

本 PASS 只认定实验边界和文本合理，无法承诺重编指令会被模型落实。若真实产物继续同样问题，应如实保留并报告能力局限，不能手写替换生成结果、掩盖失败或凭结构 PASS 交付为教学内容合格。本审阅未改代码/教材、启动服务或调用 AI。
