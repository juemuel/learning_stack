import { importLegacyAdaptiveCourse } from '../src/modules/syllabus/legacy-adaptive-import.js';
const [dataRoot, runtimeRoot, courseId] = process.argv.slice(2);
if (!dataRoot ||
  !runtimeRoot ||
  !courseId)throw new Error('Usage: import-legacy-adaptive-course <dataRoot> <runtimeRoot> <courseId>');
const report = await importLegacyAdaptiveCourse({
  dataRoot,
  runtimeRoot,
  courseId
});
console.log(JSON.stringify(report, null, 2));
