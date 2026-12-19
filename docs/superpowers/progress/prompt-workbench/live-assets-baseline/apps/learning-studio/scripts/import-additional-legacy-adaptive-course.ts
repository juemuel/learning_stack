import { importAdditionalLegacyAdaptiveCourse } from '../src/modules/syllabus/additional-legacy-adaptive-import.js';
const [dataRoot, runtimeRoot, courseId] = process.argv.slice(2);
if (!dataRoot || !runtimeRoot || courseId !== 'chinese-metaphysics') throw new Error('Usage: import-additional-legacy-adaptive-course <dataRoot> <existingRuntimeRoot> chinese-metaphysics');
console.log(JSON.stringify(await importAdditionalLegacyAdaptiveCourse({dataRoot, runtimeRoot, courseId}), null, 2));
