# 知识点标签编码计划独立审阅

结论：**PASS**，可按计划TDD实现，无必须修改项。

计划与已通过设计一致：纯codec独立文件、共享final normalize，仅明确标签元素路径；两阶段payload预扫，保持原对象/非标签/合法ID/顺序/重复，错误或超限fail closed。500上限是全部normalization事件合计，包括旧missing→false，不能只限制标签事件。

audit窄union保留旧形状/旧规则可读，新version显式，from/to由codec复算；raw-first、wx和写失败阻编译已列明。实施诊断store专项测试应实际包含伪造合法to、错误path/from、已有审计拒覆盖、缺raw和写失败，以及旧事件；现有计划“allowlist与codec可复算”及诊断store回归要求覆盖这些边界，不允许以只检查正常转换代替。

生产与workbench共用normalize，conservation先编码，不改schema/gate/prompt/旧raw/run。先RED后实现及codec/流水线/store/workbench/tsc验证、before/after与独立复审完整。明确所有flow/job终态后精准idle重启，真实普通输入新flow验证，未出现中文标签不能伪造；旧ff维持失败，diagnostic prototype不能发布。

真实交付继续要求教学PASS、可信完整provenance后才隔离发布，并查预览、正式入口/刷新/回链及原74文件保护。格式成功与教学质量分开；未来registry边界明确。新增codec+三个既有产品文件范围合理，测试可按必要依赖覆盖调整而不扩大产品语义。

本审阅未写产品、AI、浏览器、服务或运行数据。
