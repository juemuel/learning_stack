# Existing dependency restoration

The first unified RED test launch did not execute tests: jsdom failed importing the installed `@asamuzakjp/css-color@6.0.7/dist/esm/index.js` entry.

Verified the jsdom package junction and shared pnpm-store junction both resolve to the existing css-color6.0.7 directory; its package.json explicitly exports that missing file. C worktree node_modules points to the D shared installation. This was an incomplete installed package, before product implementation.

`pnpm install --frozen-lockfile --force` failed removing occupied module files (Windows access denied). A subsequent ordinary `pnpm install --frozen-lockfile` restored222 locked packages from local cache, downloaded0, and completed successfully. No package.json or pnpm-lock.yaml changes. `node -e "import('jsdom').then(()=>console.log('jsdom import OK'))"` then printed `jsdom import OK`.

The environment failure is retained separately and does not count as behavior RED evidence. The implementation owner must rerun the new tests before implementing product changes.
