const fs=require('node:fs'); const edit=(p,f)=>fs.writeFileSync(p,f(fs.readFileSync(p,'utf8')));
edit('src/web/pages/SyllabusCoursePage.tsx',s=>s.replace('        {reviewOpen && (','        <Link className="button" to={`/learn/courses/${courseId}/versions/${blueprintId}/details`}>已完成 · 查看详情</Link>{" "}\n        {reviewOpen && ('));
edit('src/web/pages/CourseDetailPage.tsx',s=>s.replace(/\) : version\.completed && !version\.hasSnapshot && !version\.ready \? \(\s*<span className="version-title">\{version.title\}<\/span>\s*\) : \(/,') : ('));
