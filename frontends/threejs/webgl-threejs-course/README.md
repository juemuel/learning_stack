# WebGL 与 Three.js 渐进式学习课程

从 WebGL 底层渲染管线、GLSL、MVP 矩阵、纹理和光照开始，逐步过渡到 Three.js 场景、几何体、材质、光源、粒子、后期处理，再进入 WebGPU、TSL、性能优化和完整数字孪生项目。

## Learning Goal

- Target learner: 已经熟悉 JavaScript / TypeScript 基础，希望系统掌握 WebGL、Three.js 和现代 3D Web 开发的学习者。
- Final deliverable: 一个可交互、可展示、可调试的智慧城市或自选数字孪生 Three.js 项目。
- Teaching style: 按版本渐进推进，每次只讲一个小主题，包含故事、概念图解、代码小段、逐行解释、小实验和检查点。

## AI Responsibilities

1. 每次先声明 Mode 和 Course。
2. 按 `/course` 指令推进大纲评审、教学、记录、总结和 HTML 可视化。
3. 教学时先解释为什么，再解释 API 怎么写。
4. WebGL 部分优先建立底层心智模型；Three.js 部分持续解释对象层级关系。
5. 遇到黑屏、纹理错误、Shader 报错或矩阵异常时，先做系统诊断。
6. 涉及 Three.js 版本、WebGPU、TSL、浏览器兼容性或 API 变动时，优先核对官方资料。
7. 保留 Markdown 作为长期归档，HTML 作为可视化学习界面。

## Directory Layout

```text
frontends/threejs/webgl-threejs-course/
  README.md
  docs/
    progress.html
    course-state.json
    v1_learn.md
    v1_learn.html
    v1_summary.md
    v1_summary.html
  v1_intro_environment/
    README.md
    package.json
    src/
```

Version files and demos are created only when the matching version is taught or completed.

## Version Roadmap

| Version | Name | Goal | Status |
|---------|------|------|--------|
| V1 | 导学、环境与 3D 坐标 | 搭建环境，理解坐标系、向量和矩阵的最小必要知识。 | Ready |
| V2 | WebGL 最小三角形 | 用 WebGL 上下文、shader、buffer 和 draw call 画出三角形。 | Planned |
| V3 | 图形渲染管线 | 理解顶点处理、裁剪、光栅化、片元处理和 gl_Position。 | Planned |
| V4 | GLSL ES 基础 | 掌握 attribute、uniform、varying 与 ShaderMaterial。 | Planned |
| V5 | 多物体绘制与动画 | 理解多物体绘制、requestAnimationFrame 和 TRS 变换。 | Planned |
| V6 | 颜色与纹理 | 掌握 UV、采样、过滤、环绕和纹理调试。 | Planned |
| V7 | MVP 与相机 | 手写模型、视图、投影矩阵和基础相机。 | Planned |
| V8 | 手写光照 | 实现 Phong 光照，理解法线和法线矩阵。 | Planned |
| V9 | Three.js 场景树 | 理解 Scene、Camera、Renderer、Mesh、Geometry、Material、Light。 | Planned |
| V10 | 几何体与 BufferGeometry | 从 WebGL buffer 迁移到 Three.js 几何体模型。 | Planned |
| V11 | 光源与阴影 | 掌握光源类型、阴影映射和性能风险。 | Planned |
| V12 | 材质系统与 PBR | 理解常见材质和 PBR 参数。 | Planned |
| V13 | 纹理高级应用 | 组合多种贴图并了解 KTX2、CanvasTexture、VideoTexture。 | Planned |
| V14 | 控制器与动画 | 使用控制器、Clock delta 和 Tween 完成动画。 | Planned |
| V15 | 粒子系统 | 实现 Shader 粒子和交互式星云。 | Planned |
| V16 | 雾、阴影与后期 | 使用雾、EffectComposer、Bloom、景深和颜色校正。 | Planned |
| V17 | WebGPU 渲染器入门 | 理解 WebGPU、WebGPURenderer、兼容性和降级。 | Planned |
| V18 | TSL 与节点材质 | 用 TSL / Node Material 实现呼吸发光材质。 | Planned |
| V19 | 高性能场景优化 | 使用 InstancedMesh、LOD、剔除和性能分析。 | Planned |
| V20 | 智慧城市数字孪生项目 | 整合 glTF、粒子交通、点击信息、镜头漫游和性能调优。 | Planned |
| V21 | 数学与调试番外 | 深入四元数、Raycaster、曲线动画和黑屏诊断。 | Planned |
| V22 | AI 辅助学习工作流 | 用 AI 辅助 Demo、错误解释、概念图解、性能分析和版本跟踪。 | Planned |

## Learning Rules

- Teach only the current version.
- Do not create multiple teaching files before the learner understands the current step.
- Every lesson includes a story or practical problem, a concept diagram, a small code block, line-by-line explanation, a small experiment, and a checkpoint.
- Ask for learner confirmation before moving to the next major step or version.
- After each completed version, update `docs/vN_learn.md`, `docs/vN_summary.md`, `docs/vN_learn.html`, `docs/vN_summary.html`, `docs/progress.html`, and `docs/course-state.json`.

## Course Commands

```text
/course review-outline @webgl-threejs
/course approve-outline @webgl-threejs
/course teach vN @webgl-threejs
/course continue @webgl-threejs
/course explain-again @webgl-threejs
/course record-step @webgl-threejs
/course complete-version vN @webgl-threejs
/course revise-version vN @webgl-threejs
/course show-progress @webgl-threejs
```

## Visual Outputs

- `docs/progress.html`: course roadmap, progress, knowledge map, risk points, and version cards.
- `docs/vN_learn.html`: two-column teaching view with steps, code, explanations, experiments, interaction notes, and checkpoints.
- `docs/vN_summary.html`: structured version summary with concepts, final code, experiment log, common mistakes, and next step.
