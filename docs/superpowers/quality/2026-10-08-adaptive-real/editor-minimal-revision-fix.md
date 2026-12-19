# Iteration14 编辑新增错式：最小修订范围澄清

真实14唯一硬失败源于editor新增错误方法示例，draft没有该算式。前次c162已收紧每条算式运算顺序核算，本次只消除“发现错误必须修订全文”的歧义：修实际错误或冻结要求缺项的对应部分，返回完整既有JSON；已正确且完整满足冻结要求的正文/题目尽量保留，不为展示编辑而新增无必要推导或错误方法例子。新增/改过句仍独立重新核算。没缺项或错误可以在完整payload中保留内容。

始终执行真实editor请求，第二次真实响应仍是唯一最终来源。没有程序草稿fallback、跳过编辑、第三次调用、semantic通过伪证或public schema变更。原c162括号/分配/每等式核对规则、factory预算及PLAN范围规则保持；无生产领域数字硬码，不修改真实raw/published。

仅模型指令表述修订，无新runtime行为；用真实14 editor引入错误作为语义RED，继续既有meaningful pipeline/factory/strictparse回归，无prompt字面测试。离线GREEN只证实流程保持，不保证真实编辑结果已达教学验收。

验证：五个聚焦文件81 tests通过（--maxWorkers=4，2.29秒）；项目typecheck、三个实验脚本strict TypeScript和diffcheck通过。未外呼；提交后与c162一起交独立定向审阅。
