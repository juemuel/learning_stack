import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, relative } from 'node:path';

// Audit only: read original bytes and Git index blobs; never rewrite provider output.
const sourceRoot = resolve(process.argv[2]);
const checkout = resolve(process.argv[3]);
const documentPrefix = 'docs/superpowers/quality/2026-10-08-adaptive-real';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const failures = [];
let checked = 0;
async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) await visit(path);
    else if (entry.name.endsWith('.raw.txt')) {
      const gitPath = `${documentPrefix}/${relative(sourceRoot, path).replaceAll('\\', '/')}`;
      const original = await readFile(path);
      const indexed = execFileSync('git', ['-c', `safe.directory=${checkout.replaceAll('\\', '/')}`, 'show', `:${gitPath}`], {
        cwd: checkout, encoding: null, maxBuffer: 2 * 1024 * 1024,
      });
      checked++;
      if (hash(original) !== hash(indexed)) failures.push(gitPath);
    }
  }
}
await visit(sourceRoot);
console.log(JSON.stringify({ checked, mismatches: failures.length, files: failures }));
if (failures.length || !checked) process.exitCode = 1;
