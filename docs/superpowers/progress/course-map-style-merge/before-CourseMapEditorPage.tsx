import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError, createAuthoringClient, type AuthoringClient } from "../api/authoring-client.js";
import type { CourseDraft, ModuleDraft } from "../../shared/authoring-contracts.js";

type EditorState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; draft: CourseDraft; working: ModuleDraft[]; dirty: boolean; saving: boolean };

type Notice = { kind: "success" | "error"; text: string; reload?: boolean };

export function CourseMapEditorPage({ client: clientProp }: { client?: AuthoringClient }) {
  const { courseId = "" } = useParams();
  const [client] = useState<AuthoringClient>(() => clientProp ?? createAuthoringClient());
  const [state, setState] = useState<EditorState>({ phase: "loading" });
  const [notice, setNotice] = useState<Notice | null>(null);

  const load = useCallback(async () => {
    setNotice(null);
    setState({ phase: "loading" });
    try {
      const draft = await client.getDraft(courseId);
      setState({ phase: "ready", draft, working: structuredClone(draft.modules), dirty: false, saving: false });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [client, courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.phase === "loading") return <p role="status">正在加载草稿…</p>;
  if (state.phase === "error") {
    return (
      <section>
        <h1>课程地图</h1>
        <div className="error-panel" role="alert">
          <span>{state.message}</span>
          <button type="button" className="button secondary" onClick={() => void load()}>重试</button>
        </div>
      </section>
    );
  }

  const updateModuleTitle = (index: number, value: string) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const working = structuredClone(prev.working);
      working[index].title = value;
      return { ...prev, working, dirty: true };
    });
  };

  const updateLessonTitle = (mi: number, li: number, value: string) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const working = structuredClone(prev.working);
      working[mi].lessons[li].title = value;
      return { ...prev, working, dirty: true };
    });
  };

  const addModule = () => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      // Unique id even after delete-then-add (Task 17 hardening mandate): loaded
      // drafts may carry arbitrary module ids, so scan upward from count+1 past
      // any id already in use instead of assuming contiguous m1..mN.
      const taken = new Set(prev.working.map((module) => module.id));
      let seq = prev.working.length + 1;
      while (taken.has(`m${seq}`)) seq += 1;
      return { ...prev, working: [...prev.working, { id: `m${seq}`, title: "", lessons: [] }], dirty: true };
    });
  };

  const addLesson = (mi: number) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const working = structuredClone(prev.working);
      const module = working[mi];
      const taken = new Set(module.lessons.map((lesson) => lesson.id));
      let seq = module.lessons.length + 1;
      while (taken.has(`${module.id}--l${seq}`)) seq += 1;
      module.lessons.push({ id: `${module.id}--l${seq}`, title: "", goal: "", content: null });
      return { ...prev, working, dirty: true };
    });
  };

  const removeModule = (mi: number) => {
    setState((prev) => (prev.phase === "ready" ? { ...prev, working: prev.working.filter((_, i) => i !== mi), dirty: true } : prev));
  };

  const removeLesson = (mi: number, li: number) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const working = structuredClone(prev.working);
      working[mi].lessons = working[mi].lessons.filter((_, i) => i !== li);
      return { ...prev, working, dirty: true };
    });
  };

  const moveModule = (index: number, dir: -1 | 1) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const target = index + dir;
      if (target < 0 || target >= prev.working.length) return prev;
      const working = structuredClone(prev.working);
      [working[index], working[target]] = [working[target], working[index]];
      return { ...prev, working, dirty: true };
    });
  };

  const moveLesson = (mi: number, li: number, dir: -1 | 1) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const working = structuredClone(prev.working);
      const lessons = working[mi].lessons;
      const target = li + dir;
      if (target < 0 || target >= lessons.length) return prev;
      [lessons[li], lessons[target]] = [lessons[target], lessons[li]];
      return { ...prev, working, dirty: true };
    });
  };

  const save = async () => {
    if (state.phase !== "ready") return;
    setNotice(null);
    setState((prev) => (prev.phase === "ready" ? { ...prev, saving: true } : prev));
    try {
      const updated = await client.saveDraft(courseId, state.draft.draftRevision, { modules: state.working });
      setState({ phase: "ready", draft: updated, working: structuredClone(updated.modules), dirty: false, saving: false });
      setNotice({ kind: "success", text: "已保存" });
    } catch (error) {
      setState((prev) => (prev.phase === "ready" ? { ...prev, saving: false } : prev));
      if (error instanceof ApiError && error.code === "DRAFT_STALE") {
        setNotice({ kind: "error", text: "他人已修改此草稿，需要刷新后重新编辑。", reload: true });
      } else {
        setNotice({ kind: "error", text: error instanceof Error ? error.message : "保存失败" });
      }
    }
  };

  return (
    <section>
      <h1>课程地图 · {state.draft.title}</h1>
      <p className="page-meta">ID：{state.draft.id} · draftRevision {state.draft.draftRevision}</p>

      {notice && (
        <p className="notice" role={notice.kind === "error" ? "alert" : "status"}>
          {notice.text}
          {notice.reload && (
            <button type="button" className="button link" onClick={() => void load()}>放弃本地修改并重新加载</button>
          )}
          <button type="button" className="button link" onClick={() => setNotice(null)}>关闭</button>
        </p>
      )}

      <button type="button" className="button secondary" disabled={state.saving} onClick={addModule}>添加模块</button>

      <ul className="map-module-list">
        {state.working.map((module, mi) => (
          <li key={module.id} className="map-module">
            <label>
              模块标题
              <input type="text" value={module.title} disabled={state.saving} onChange={(event) => updateModuleTitle(mi, event.target.value)} aria-label={`模块 ${mi + 1} 标题`} />
            </label>
            <button type="button" className="button secondary" disabled={state.saving || mi === 0} onClick={() => moveModule(mi, -1)} aria-label={`模块 ${mi + 1} 上移`}>上移</button>
            <button type="button" className="button secondary" disabled={state.saving || mi === state.working.length - 1} onClick={() => moveModule(mi, 1)} aria-label={`模块 ${mi + 1} 下移`}>下移</button>
            <button type="button" className="button secondary" disabled={state.saving} onClick={() => addLesson(mi)}>添加章节</button>
            <button type="button" className="button link-danger" disabled={state.saving} onClick={() => removeModule(mi)}>删除模块</button>
            <ul className="map-lesson-list">
              {module.lessons.map((lesson, li) => (
                <li key={lesson.id}>
                  <label>
                    章节标题
                    <input type="text" value={lesson.title} disabled={state.saving} onChange={(event) => updateLessonTitle(mi, li, event.target.value)} aria-label={`模块 ${mi + 1} 章节 ${li + 1} 标题`} />
                  </label>
                  <button type="button" className="button secondary" disabled={state.saving || li === 0} onClick={() => moveLesson(mi, li, -1)} aria-label={`模块 ${mi + 1} 章节 ${li + 1} 上移`}>上移</button>
                  <button type="button" className="button secondary" disabled={state.saving || li === module.lessons.length - 1} onClick={() => moveLesson(mi, li, 1)} aria-label={`模块 ${mi + 1} 章节 ${li + 1} 下移`}>下移</button>
                  <button type="button" className="button link-danger" disabled={state.saving} onClick={() => removeLesson(mi, li)}>删除</button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      <p className="editor-actions">
        <button type="button" className="button" disabled={state.saving || !state.dirty} onClick={() => void save()}>
          {state.saving ? "保存中…" : "保存"}
        </button>
        <Link to="/author/courses">返回课程库</Link>
      </p>
    </section>
  );
}
