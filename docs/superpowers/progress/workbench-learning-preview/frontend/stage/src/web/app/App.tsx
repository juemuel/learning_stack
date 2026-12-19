import {WorkbenchLearningPreviewPage} from "../pages/WorkbenchLearningPreviewPage.js";
import { PromptWorkbenchPage } from "../pages/PromptWorkbenchPage.js";
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { AuthoringCoursesPage } from "../pages/AuthoringCoursesPage.js";
import { AuthorRevisionsPage } from "../pages/AuthorRevisionsPage.js";
import { CourseCatalogPage } from "../pages/CourseCatalogPage.js";
import { CourseDetailPage } from "../pages/CourseDetailPage.js";
import { CourseMapEditorPage } from "../pages/CourseMapEditorPage.js";
import { CreateCourseWizardPage } from "../pages/CreateCourseWizardPage.js";
import { LegacyLessonPage } from "../pages/LegacyLessonPage.js";
import { CourseContractPage } from "../pages/CourseContractPage.js";
import { NlSyllabusCreatePage } from "../pages/NlSyllabusCreatePage.js";
import { SyllabusCoursePage } from "../pages/SyllabusCoursePage.js";
import { CompletedVersionDetailsPage } from "../pages/CompletedVersionDetailsPage.js";
import { VersionLearningPage } from "../pages/VersionLearningPage.js";
import { ReviewCoursePage } from "../pages/ReviewCoursePage.js";
import { ReviewSessionPage } from "../pages/ReviewSessionPage.js";

/**
 * Workspace shell: 学习 / 制作. 学习 lists imported courses and opens legacy HTML
 * read-only; 制作 hosts the merged course library (legacy read-only rows + authored
 * drafts/published) with routes for the create wizard, map editor, and revision
 * history. No dashboard statistics or fake learning progress.
 */
function WorkspaceLayout() {
  const isPromptWorkbench = useLocation().pathname === "/author/prompts";
  return (
    <>
      <div className="app-shell">
        <a className="skip-link" href="#main-content">
          跳到主要内容
        </a>
        <header className="workspace-bar">
          <p className="app-title">Learning Studio</p>
          <nav className="workspace-switch" aria-label="工作区切换">
            <NavLink to="/learn/courses">学习</NavLink>
            <NavLink to="/author/courses">制作</NavLink>
          </nav>
        </header>
        <div className="workspace-body">
          <nav className="side-nav" aria-label="工作区导航">
            <p className="side-nav-group">学习</p>
            <NavLink to="/learn/courses">课程</NavLink>
            <p className="side-nav-group">制作</p>
            <NavLink to="/author/courses">课程库</NavLink>
            <NavLink to="/author/syllabus/new">用 AI 创建课程</NavLink>
            <NavLink to="/author/prompts">AI 提示词</NavLink>
          </nav>
          <main className={`content ${isPromptWorkbench ? "content-prompt-canvas" : ""}`} id="main-content">
            <Routes>
              <Route path="/" element={<Navigate to="/learn/courses" replace />} />
              <Route path="/learn/courses" element={<CourseCatalogPage />} />
              <Route path="/learn/courses/:courseId" element={<CourseDetailPage />} />
              <Route path="/learn/courses/:courseId/versions/:blueprintId" element={<VersionLearningPage />} />
              <Route path="/learn/courses/:courseId/versions/:blueprintId/details" element={<CompletedVersionDetailsPage />} />
              <Route path="/review/courses/:courseId" element={<ReviewCoursePage />} />
              <Route path="/review/courses/:courseId/sessions/:mode" element={<ReviewSessionPage />} />
              <Route path="/learn/courses/:courseId/legacy/:assetId" element={<LegacyLessonPage />} />
              <Route path="/author/prompts/flows/:flowId/preview" element={<WorkbenchLearningPreviewPage/>}/>
              <Route path="/author/prompts" element={<PromptWorkbenchPage />} />
              <Route path="/author/courses" element={<AuthoringCoursesPage />} />
              <Route path="/author/courses/new" element={<CreateCourseWizardPage />} />
              <Route path="/author/syllabus/new" element={<NlSyllabusCreatePage />} />
              <Route path="/author/contract/:courseId" element={<CourseContractPage />} />
              <Route path="/author/syllabus/:courseId" element={<SyllabusCoursePage />} />
              <Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
              <Route path="/author/revisions" element={<AuthorRevisionsPage />} />
              <Route
                path="*"
                element={
                  <section>
                    <h1>页面不存在</h1>
                    <p>
                      这个地址没有对应的内容。<NavLink to="/learn/courses">返回课程列表</NavLink>
                    </p>
                  </section>
                }
              />
            </Routes>
          </main>
        </div>
      </div>
    </>
  );
}

export function App() { return <BrowserRouter><WorkspaceLayout /></BrowserRouter>; }
