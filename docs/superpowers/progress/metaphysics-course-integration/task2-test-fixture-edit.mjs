import { readFileSync, writeFileSync } from 'node:fs';
const path = 'C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio/tests/adaptive/adaptive-teaching-contract.test.ts';
let source = readFileSync(path, 'utf8');
source = source.replace('  }\n  base.learningDesign.competencyGoal', '  } else {\n    base.blueprint.learningGoal = "在同风险且可兑现条件下计算PV与FV并解释复利指数";\n    base.blueprint.scope = "货币时间价值、正反向换算、两期复利与参数变化实验";\n    base.learningDesign.progression = [{ stage: "货币时间价值", purpose: "用完整数值代入计算PV与FV，再改变利率观察逐期变化", expectedEvidence: ["在新参数情境独立计算FV并解释指数"] }];\n  }\n  base.learningDesign.competencyGoal');
source = source.replace('  expect(request.system).toContain("For conceptual or symbolic goals");', '  expect(request.system).toContain("For conceptual or symbolic goals");\n  expect(request.system).toContain("only for an actual numerical error");\n  expect(request.system).toContain("for conceptual errors contrast the relevant rules and relationships");');
writeFileSync(path, source);
