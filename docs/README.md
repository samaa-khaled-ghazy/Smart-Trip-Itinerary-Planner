# Submission artifacts

| Requirement | File(s) |
|---|---|
| axe-core audit (0 critical / serious) | `a11y/axe-report.md`, `a11y/axe-report.json`, `a11y/*.png` (7 audited UI states, light + dark + every modal) |
| React Profiler export + Chrome trace, 500+ cards | `performance/react-profile.json`, `performance/chrome-trace.json`, `performance/profiler-summary.png`, `performance/seeded-520.png` |
| Render-bottleneck analysis (150–250 words) | `performance/ANALYSIS.md` |
| Vite production build with code-split chunks | `build/vite-build-output.png`, `build/vite-build-output.txt` |

Regenerate: `npm run audit:a11y` (needs `npm run preview` running) and `node scripts/perfProfile.js` (needs `npm run dev` running).
