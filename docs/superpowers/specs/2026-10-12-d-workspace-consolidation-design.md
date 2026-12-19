# 固定D盘主工作区

用户明确要求固定D:/proj/learning_stack。此前C附属副本长期承担实际产品源码与4450运行，D保留早期代码/用户修改/证据；不自动同步造成新修改不生效。本次彻底统一源码、构建和启动为D，不将一次局部搬运当成解决。

合入范围apps/learning-studio产品源码、scripts、tests、配置及文档（排除node_modules、dist、.env、.git和所有data/runtime）。以C成熟功能树为基础，D-only合法文件保留，D/C同名差异分类并记录。D现有未提交CourseMap/CourseDetail/styles/test修改必须保留；最新版本筛选、继续学习卡片和新增CSS按可追踪增量整合进C对应文件。不能覆盖C自适应课程、工作台、归档、发布回链等后续行为，也不能直接复制旧D整文件回退功能。所有原D产品文件before/hash备份，所有source文件CAS检查后写D，遇并发变化停止重算。不改C产品，无递归删除。

D/.git和已有未提交data修改保留。runtime仍D/.learning-studio/cfa-adaptive，真实provider/env与端口4450保持，迁移前后全runtime和data hash核对；用户原教材/题目/进度、flow/raw/receipt/prompt配置均不改。C现暂保留回退副本，不再从它构建/启动；不声称Git已merge，不虚构提交。

添加D根项目明确AGENTS工作区约束（若已存在则保留并窄增），把D作为未来所有代理默认执行目录；已有C附件是历史副本，未经明确请求不复用它。提供D根scripts/start-learning-studio.ps1固定解析本脚本所在repo及app目录，默认先build:web，再从D源码启动既有start-cfa-learning.ts，环境/数据路径固定原D，Node从可用runtime查找但不会切源码到C。不按端口盲杀进程、不自动覆盖env。另提供部署/重启的证据脚本，必须准确核对现PID和所有job/flow终态后停止旧C服务并hidden启动D服务。

验收：冲突独立复核，D前后端类型及完整测试/构建；真实课程overview默认已完成/零完成all/继续学习/全量切换、工作台节点/归档和正式入口仍可用，D服务cmd使用绝对D脚本与cwdD，HTTP资源来自D dist/web。归档验收可重用读已有false侧文件，不新AI/新发布。所有runtime/data原文件哈希不变，原D特有文件保留。最终说明日常修改D后通过固定脚本build/start，不再需要C-D同步。
