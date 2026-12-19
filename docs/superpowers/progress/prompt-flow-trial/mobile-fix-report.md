# Mobile B2 CSS fix

Source HEAD: ac3e6405a5ce7bf57035824d252e0ff5352f07e5. Only `apps/learning-studio/src/web/styles.css` changed; changes remain unstaged and no commit was created.

Read mobile-fix-brief.md and visually inspected the actual browser-mobile-flow-sidebar.png. At 390x844, the screenshot shows the fixed page height and wrapped camera toolbar/hint consuming nearly all of the 180px workspace, leaving the reported 44.53px camera. Document width was already 390px.

The added max-width:700px rules apply automatic page height only when a visible flow host is present. The flow host, run panel and canvas workspace size to their content instead of clipping inside a fixed flex height. The actual flow camera viewport reserves 280px, with its wrapping toolbar/hint taking additional intrinsic space. The document can therefore scroll vertically to the complete camera and its overlay sidebar. Sidebar positioning, width, resize handle and internal scroll remain intact. Hidden flow hosts preserve their existing display:none behavior; independent prompt-editor page sizing and desktop rules are unchanged. No TSX, execution behavior, backend or DTO was modified.

Verification:

```text
git diff --check
exit 0 (only LF/CRLF conversion notice)

pnpm exec vite build --outDir D:/proj/learning_stack/docs/superpowers/progress/prompt-flow-trial/isolated-web
exit 0; 153 modules transformed; built in 169ms
assets/index-AE3o6oVQ.css 29.53kB
assets/index-CZKuKPsi.js 483.82kB
```

Evidence: mobile-fix.diff, mobile-fix-diff-check.txt, mobile-fix-build.txt, mobile-fix-source-hashes.json. No tests/typecheck were repeated for this CSS-only correction, as directed. No services, real AI or live dist were used.

ALL SOURCE STOP. Root's fresh scoped review and actual 390px viewport/ancestor measurements, scrolling/sidebar usability and desktop acceptance remain independent pending checks. The 280px rule is an implementation value, not a claimed browser measurement.
