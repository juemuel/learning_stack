import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError, createAuthoringClient, type AuthoringClient } from "../api/authoring-client.js";
import type { CreateCourseInput, CourseDraft, LayoutPreset } from "../../shared/authoring-contracts.js";

// Spec §3.3 author slug charset — no underscore.
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

interface NewLesson {
  key: string;
  id: string;
  title: string;
  goal: string;
}
interface NewModule {
  key: string;
  id: string;
  title: string;
  lessons: NewLesson[];
  nextLessonSeq: number;
}

function makeId(parent: string | undefined, seq: number): string {
  return parent ? `${parent}--l${seq}` : `m${seq}`;
}

export function CreateCourseWizardPage({ client: clientProp }: { client?: AuthoringClient }) {
  const [client] = useState<AuthoringClient>(() => clientProp ?? createAuthoringClient());
  const navigate = useNavigate();

  // One idempotency key per logical create attempt; reused on retries.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [language, setLanguage] = useState("zh-CN");
  const [layoutPreset] = useState<LayoutPreset>("workbook-two-column");
  const [modules, setModules] = useState<NewModule[]>([]);
  const nextModuleSeqRef = useRef(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idTaken, setIdTaken] = useState(false);
  const [focusSlug, setFocusSlug] = useState(false);
  const slugInputRef = useRef<HTMLInputElement>(null);

  // Focus the just-remounted slug input after 返回修改 ID jumps back to step 1.
  // Runs after commit so the ref is attached; no rAF timing games needed.
  useEffect(() => {
    if (step === 1 && focusSlug) {
      slugInputRef.current?.focus();
      setFocusSlug(false);
    }
  }, [step, focusSlug]);

  const slugValid = SLUG_RE.test(slug);
  const step1Valid = title.trim() !== "" && slugValid && language.trim() !== "";
  const step2Valid =
    modules.length > 0 &&
    modules.every((module) => module.title.trim() !== "" && module.lessons.length > 0 && module.lessons.every((lesson) => lesson.title.trim() !== ""));

  const addModule = () => {
    const seq = ++nextModuleSeqRef.current;
    setModules((prev) => [...prev, { key: crypto.randomUUID(), id: makeId(undefined, seq), title: "", lessons: [], nextLessonSeq: 0 }]);
  };

  const addLesson = (moduleKey: string) => {
    setModules((prev) =>
      prev.map((module) => {
        if (module.key !== moduleKey) return module;
        const seq = module.nextLessonSeq + 1;
        return { ...module, nextLessonSeq: seq, lessons: [...module.lessons, { key: crypto.randomUUID(), id: makeId(module.id, seq), title: "", goal: "" }] };
      })
    );
  };

  const patch = (setter: (prev: NewModule[]) => NewModule[]) => setModules(setter);

  const fixSlug = () => {
    setError(null);
    setIdTaken(false);
    setFocusSlug(true);
    setStep(1);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setIdTaken(false);
    const payload: CreateCourseInput = {
      id: slug,
      title,
      description,
      language,
      layoutPreset,
      modules: modules.map((module) => ({ id: module.id, title: module.title, lessons: module.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title, goal: lesson.goal })) }))
    };
    try {
      const draft: CourseDraft = await client.createCourse(payload, idempotencyKey);
      navigate(`/author/courses/${draft.id}/map`, { replace: true });
    } catch (err) {
      setSaving(false);
      if (err instanceof ApiError && err.code === "COURSE_ID_TAKEN") {
        setIdTaken(true);
        setError("课程 ID 已被占用，请修改后重试");
      } else {
        setError(err instanceof Error ? err.message : "保存失败");
      }
    }
  };

  return (
    <section>
      <h1>新建课程</h1>
      <p className="page-meta">步骤 {step} / 3：{step === 1 ? "基本信息" : step === 2 ? "模块与章节" : "确认与保存"}</p>

      {error && (
        <div className="error-panel" role="alert">
          <span>{error}</span>
          <button type="button" className="button secondary" onClick={() => setError(null)}>关闭</button>
          {idTaken && (
            <button type="button" className="button secondary" onClick={fixSlug}>返回修改 ID</button>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="wizard-step">
          <label>标题 *<input type="text" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <label>
            slug（课程 ID）*
            <input
              ref={slugInputRef}
              type="text"
              value={slug}
              onChange={(event) => setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
              aria-describedby="slug-hint"
            />
          </label>
          <p id="slug-hint" className="muted">{slugValid ? `完整 ID：${slug}` : "（需小写字母/数字/连字符，不含下划线）"}</p>
          <label>描述<textarea value={description} onChange={(event) => setDescription(event.target.value)} /></label>
          <label>语言 *<input type="text" value={language} onChange={(event) => setLanguage(event.target.value)} /></label>
          <p>
            <button type="button" className="button" disabled={!step1Valid} onClick={() => setStep(2)}>下一步</button>
          </p>
        </div>
      )}

      {step === 2 && (
        <div className="wizard-step">
          <h2>模块与章节</h2>
          {modules.length === 0 && <p className="muted">还没有模块，先添加一个。</p>}
          {modules.map((module, mi) => (
            <fieldset key={module.key} className="module-block">
              <legend>模块 {mi + 1}</legend>
              <label>
                模块 {mi + 1} 标题 *
                <input
                  type="text"
                  value={module.title}
                  onChange={(event) => patch((prev) => prev.map((m) => (m.key === module.key ? { ...m, title: event.target.value } : m)))}
                />
              </label>
              <button type="button" className="button secondary" aria-label={`${module.title || `模块 ${mi + 1}`} 添加章节`} onClick={() => addLesson(module.key)}>
                添加章节
              </button>
              <button type="button" className="button link-danger" onClick={() => patch((prev) => prev.filter((m) => m.key !== module.key))}>
                删除模块
              </button>
              <ul className="lesson-list">
                {module.lessons.map((lesson, li) => (
                  <li key={lesson.key}>
                    <label>
                      章节 {li + 1} 标题 *
                      <input
                        type="text"
                        value={lesson.title}
                        onChange={(event) =>
                          patch((prev) => prev.map((m) => (m.key === module.key ? { ...m, lessons: m.lessons.map((l) => (l.key === lesson.key ? { ...l, title: event.target.value } : l)) } : m)))
                        }
                      />
                    </label>
                    <button
                      type="button"
                      className="button link-danger"
                      onClick={() => patch((prev) => prev.map((m) => (m.key === module.key ? { ...m, lessons: m.lessons.filter((l) => l.key !== lesson.key) } : m)))}
                    >
                      删除
                    </button>
                  </li>
                ))}
              </ul>
            </fieldset>
          ))}
          <p>
            <button type="button" className="button secondary" onClick={addModule}>添加模块</button>
          </p>
          <p>
            <button type="button" className="button secondary" onClick={() => setStep(1)}>上一步</button>
            <button type="button" className="button" disabled={!step2Valid} onClick={() => setStep(3)}>下一步</button>
          </p>
        </div>
      )}

      {step === 3 && (
        <div className="wizard-step">
          <h2>确认与保存</h2>
          <dl className="summary-list">
            <dt>标题</dt><dd>{title}</dd>
            <dt>完整 ID</dt><dd>{slug}</dd>
            <dt>语言</dt><dd>{language}</dd>
            <dt>布局</dt><dd>{layoutPreset}</dd>
            <dt>模块</dt>
            <dd>
              <ul>
                {modules.map((module) => (
                  <li key={module.key}>
                    <p>{module.title} · {module.lessons.length} 个章节</p>
                    {module.lessons.length > 0 && (
                      <ul>
                        {module.lessons.map((lesson) => (
                          <li key={lesson.key}>{lesson.title}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </dd>
          </dl>
          <p>
            <button type="button" className="button secondary" onClick={() => setStep(2)}>上一步</button>
            <button type="button" className="button" disabled={saving} onClick={() => void save()}>
              {saving ? "保存中…" : "保存草稿"}
            </button>
          </p>
          <p className="muted"><Link to="/author/courses">返回课程库</Link></p>
        </div>
      )}
    </section>
  );
}
