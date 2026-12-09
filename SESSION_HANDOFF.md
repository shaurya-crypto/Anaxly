# Session Handoff — Frontend improvements on `release/final-v1`

_Last updated: 2026-12-09_

## Where things stand

- **Branch:** `feat/frontend-improvements`, branched from `origin/release/final-v1` (commit `a477db3`, shaurya-crypto, "merge history into progress and remove testing routes & bypasses").
- **PR:** opened against `release/final-v1` (see the PR linked from this branch).
- **Checks:** `npx tsc --noEmit -p .` clean · `npm run test:classroom` passes.
- **Local run:** `npm install` then `npm run dev` (port 3000). If `tsc` reports errors under `.next/types/...` for deleted routes, delete `.next` (stale build types).

## Important local caveat

`.env.local` has **no `GEMINI_API_KEY`**. Without it `/api/tools/generate` returns the built-in sample (`source: crash-course-local`) and charges no tokens. Every tool was reviewed on sample content only. Add the key and restart to review real AI output.

## What this branch changed (17 commits)

| Area | Change |
|---|---|
| Tools hub (`ToolsHubView.tsx`) | Labels moved under artwork, equal-height featured cards, lone last card spans the row, "token" wording, "Open 3D models" casing |
| Mock test | Scope picker (Full syllabus / weekly mocks); before, scope silently = first chapter of default subject. "New paper · 5 tokens" buttons; single cost line |
| All tools | `_sampleMode` flag + "This is a built-in sample… no tokens charged · Try again" banner when `source !== 'gemini'`; chapter-bar Generate only after first run ("New · N tokens"); saved runs sync subject/chapter pickers (`openSavedArtifact`) |
| Last minute revision | No stretched empty card; notes rendered via `NotesPreview` (no raw `#`/`**`); NCERT refs de-duplicated with page pill |
| Flowcharts | Nothing rendered before data; per-diagram `%%{init}` wrappingWidth 280 (only on real Mermaid source); repeated node details dropped (`mermaidRenderer.ts`) |
| Question generator | "Hide solution" label |
| Practice paper | Marks = sum of questions (blueprint note when short); pipeline hidden until run; print only `[data-print-root]` (rule in `globals.css`) |
| 3D models | "Live measurements" panel (`solidMeasurements`), `onParamsChange` on `VisualizationViewport`; slider label "Length / Diameter" (scene uses r = dimension1/2); one rolling 3D artifact |
| Flash cards | Needs review / Got it / Easy, "Known n/N · m to review", deck-done summary with review-missed; fallback deck honours `cardCount` |
| Quick practice | Score, sprint summary, "Time's up" (hides "Solved in time"), mm:ss clock |
| Sketch pad | Single "Teach this sketch live" button (toolbar) |
| Token store | Plain-language rates, no "Tier N"/"tok" jargon |
| Schedule | Locked crash days: no "Mark all done", tick boxes disabled (`evaluateCrashDayUnlock`) |
| Mascot | Welcome copy no longer points at "Coming soon" syllabus |
| Tests | Restored `src/tests/*Verification.ts` (deleted by release); stale exact-string asserts changed to rule-level regexes; `npm run test:classroom` |

## Done on 2026-12-09

- **Billing hole closed** (`0fae7c3`): `/api/tools/generate` trusted a client `requestId`, so resending one hit the "already processed" path and returned a fresh generation for 0 tokens. It is now server-minted. `/api/tools/sketch-analyze` keys on a hash of the image. Both routes return 402/503 with no content if the charge fails.
- **Textbook figures on questions** (`f47fbc0`): `src/lib/textbookFigureIndex.json` + `findCitedFigures()`. Questions citing "Fig. N.M" in the mock test, question generator and quick practice show the book figure. Coverage: Class 9 Science ch2–13, Class 9 Maths ch3,5,6,8,9,10,12,13,14, Class 10 Maths ch6,8,9,10,11,12,14. No Class 10 Science or Class 11/12 figures extracted yet. To add more, put `public/extracted_diagrams/<folder>/manifest.json` there and rebuild the index (same naming: `math10_chN`, …; a new naming scheme is needed for Class 10 Science).
- **Distance formula** (`6a7a8c6`): Class 9 Maths Ch 1 now starts from the full √ formula (#23).
- **Naming** (`78fe442`): the UI shows "Mathematics" everywhere; catalog keys stay `Maths`.
- **Reviewed, OK**: `middleware.ts` change only skips `.glb/.bin/.mjs` static files. The token-wallet migration uses `security definer`, `search_path=''` and service-role-only grants, plus an advisory lock per email.

## Open items / next steps

1. **Add `GEMINI_API_KEY` locally** and re-review each tool's real output (mock test 80-mark structure, flashcards, question sets).
2. **Figures still missing** for Class 10 Science and Classes 11–12 (need extraction from the PDFs).
3. **Wallet edge cases (minor)**: `spend_user_tokens` matches `idempotency_key like key || ':%'`, so `_` in a key acts as a wildcard (only within one user's keys). The lock is per email, so two emails sharing one `user_id` could race. `/api/tokens/consume` takes `sessionRunId` from the client, so resending the same minute isn't charged twice (fine) but a client could under-report minutes.
4. **Product call:** three disabled "Coming soon" buttons on the Schedule toolbar (Exam dates, Add task, Timetable maker).
5. **Not yet checked:** classroom page on mobile widths and during a live session (TalkingHead avatar is already lazy-loaded via dynamic `import()`).
6. **Before deploy:** confirm the token-wallet migration is applied on the production Supabase project.
