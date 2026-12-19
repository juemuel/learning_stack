import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
const source = resolve(process.argv[2]);
const checkout = resolve(process.argv[3]);
const records = JSON.parse(await readFile(resolve(source, 'real-response-hashes.json'), 'utf8'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const mismatches = [];
for (const record of records) {
  const relative = record.path.replaceAll('\\', '/');
  const indexed = execFileSync('git', ['-c', `safe.directory=${checkout.replaceAll('\\', '/')}`, 'show', `:docs/superpowers/progress/cfa-course-integration/${relative}`], { cwd: checkout, encoding: null, maxBuffer: 2 * 1024 * 1024 });
  const original = await readFile(resolve(source, record.path));
  if (digest(indexed) !== record.sha256 || digest(original) !== record.sha256) mismatches.push(relative);
}
console.log(JSON.stringify({ checked: records.length, mismatches: mismatches.length, files: mismatches }));
if (mismatches.length || records.length !== 3) process.exitCode = 1;
