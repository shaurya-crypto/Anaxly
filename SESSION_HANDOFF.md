# Session Handoff — Frontend improvements on `release/final-v1`

_Last updated: 2026-12-08_

## Where things stand

- **Branch:** `feat/frontend-improvements`, branched from `origin/release/final-v1` (commit `a477db3`, shaurya-crypto, "merge history into progress and remove testing routes & bypasses").
- **PR:** opened against `release/final-v1` (see the PR linked from this branch).
- **Checks:** `npx tsc --noEmit -p .` clean · `npm run test:classroom` passes.
- **Local run:** `npm install` then `npm run dev` (port 3000). If `tsc` reports errors under `.next/types/...` for deleted routes, delete `.next` (stale build types).

## Important local caveat

`.env.local` has **no `GEMINI_API_KEY`**. Without it `/api/tools/generate` returns the built-in sample (`source: crash-course-local`) and charges no tokens. Every tool was reviewed on sample content only. Add the key and restart to review real AI output.

## What this branch changed (13 commits)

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

## Open items / next steps

1. **Add `GEMINI_API_KEY` locally** and re-review each tool's real output (mock test 80-mark structure, flashcards, question sets).
2. **Textbook figures for questions** (AGENTS.md #12): questions citing "Fig. 1.3" show no figure. `public/extracted_diagrams/` folder names (`ch10`, `math9_ch10`, …) don't encode class/subject reliably — needs a chapter→figure index before binding.
3. **Content invariant #23:** crash-course content (Class 9 Maths Ch 1 revision sample) uses the |x₂ − x₁| distance shortcut. Fix in `public/crash_course/...` JSON.
4. **Naming:** "Maths" vs "Mathematics" mixed in saved-run titles and subjects.
5. **Product call:** three disabled "Coming soon" buttons on the Schedule toolbar (Exam dates, Add task, Timetable maker).
6. **Not yet checked:** classroom page on mobile widths and during a live session (TalkingHead avatar is already lazy-loaded via dynamic `import()`).
7. **Review before deploy:** `supabase/migrations/20261205120000_dashboard_token_wallet.sql` (588 lines) and the `middleware.ts` change that came with "remove bypasses" in the release commit.
