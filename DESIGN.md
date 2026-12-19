# Design: Anaxly Scholastic Vellum System

The locked visual system for Anaxly (Classes 9–12, CBSE / ICSE / IB). Every dashboard page, study tool, and exam screen reads this first and shares its tokens.

## System
- **Product**: Calm, scholarly desk workspace for Indian Classes 9–12 students preparing for boards.
- **Character**: Disciplined, inked, unhurried. Surfaces behave like archival cream paper (`#FAF8F4`) and clean index cards (`#FFFFFF`) framed by Royal Prussian Indigo (`#1F3852`).
- **World**: Ink, ruled parchment, botanical chalkboard, scientific instruments.
- **Signature**: Warm vellum canvas paired with deep Prussian indigo action chrome and six high-contrast subject-coded tonal families — never purple-blue SaaS gradients, pulsing dots, glows, or tracked ALL-CAPS eyebrow noise.

## Tokens (`src/app/globals.css` + `tailwind.config.ts`)
- **Surfaces & Ink**:
  - `--canvas-base: #FAF8F4` · `--canvas-surface: #FFFFFF` · `--canvas-soft: #F4F1EA`
  - `--border-subtle: #E2E6EA` · `--border-strong: #CBD5E1`
  - `--ink-primary: #0F172A` · `--ink-secondary: #334155` · `--ink-muted: #64748B`
- **Primary Brand Chrome**:
  - `--accent-primary: #1F3852` · `--accent-warm: #255D88` · `--accent-sage: #2E6347`
- **Six Scholarly Tonal Families** (each has `-soft`, `-border`, and WCAG AA `>= 4.5:1` `-ink`):
  - **Navy (`--tone-navy-*`)**: Core mocks, board mode, Physics (`#162E45` on `#EAF1F7`, border `#BFD3E6`)
  - **Cobalt (`--tone-cobalt-*`)**: Mathematics, quantitative rank, active states (`#1D4E78` on `#ECF3FA`, border `#C2D8EE`)
  - **Sage (`--tone-sage-*`)**: Science, Biology, mastery, Focus gains, tutor feedback (`#21573B` on `#EAF4EE`, border `#BDDCCB`)
  - **Amber (`--tone-amber-*`)**: Streaks, Recovery Quest, Economics, quick sprint cards (`#8A520F` on `#FCF4E4`, border `#EAD2A2`)
  - **Plum (`--tone-plum-*`)**: Chemistry, Case-based / Exams, parent alerts (`#6E2B4B` on `#F7EEF2`, border `#E2C6D3`)
  - **Teal (`--tone-teal-*`)**: Accountancy, Business Studies, flashcard recall (`#115E59` on `#E8F5F3`, border `#B3DDD6`)

## Shared Helpers & Controls
- **Subject & Category Helper**: `src/lib/scholasticTones.ts` (`getSubjectTone`, `SCHOLASTIC_TONES`) maps subjects and card tones consistently across `HomeExtras`, `ScheduleView`, `CrashCoursePracticeView`, `ToolsHubView`, `LeaderboardView`, `TokenStoreView`, and `StitchDashboardView`.
- **Spacing & Typography**: 4px rhythm (`4, 8, 12, 16, 24, 32`), `Inter` with `tabular-nums` for scores, timers, marks, and ranks; `min-h-10` / `min-h-11` interactive targets; crisp `:focus-visible` ring on every control.
- **Accessibility & Motion**: Light color scheme with `@media (forced-colors: active)` fallbacks, iconography paired with every colored status pill (never color alone), and `prefers-reduced-motion: reduce` immediate cutoffs.
