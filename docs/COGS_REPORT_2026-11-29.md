# AI Tutor COGS report

**Prepared:** 29 November 2026  
**Conversion used:** US$1 = ₹93, as requested  
**Scope:** costs implied by the current repository plus transparent usage scenarios. This is a planning report, not an account invoice.

## 1. Executive readout

The current app has no usage ledger that records Gemini token counts per student/class, so a truly exact historical or future cost for a particular class cannot be read from this checkout. The Gemini Live API bills each turn using its context, and that context can include prior turns. The numbers below therefore give (a) published provider rates, which are exact as checked on the preparation date, and (b) reproducible example costs from stated usage assumptions. For reliable per-student pricing, add per-request usage capture and reconcile it with provider billing.

The biggest controllable classroom line items in the current code paths are:

1. Gemini Live input and generated audio minutes.
2. Gemini Live text/transcription tokens and context reprocessing across turns.
3. Optional Simli avatar minutes.
4. Model calls for tutor reasoning, diagrams, quiz generation, and future flashcards.
5. Monthly hosting, database, file delivery, and payment processing.

The camera preview on the student’s device is local-only. It is **not streamed to Gemini**, so student camera-on time currently adds **$0 / ₹0** in Gemini video input charges. Gemini-generated avatar video and Simli are separate features and may have their own costs.

## 2. What the repository actually does

| Feature | Current implementation evidence | Cost treatment |
|---|---|---|
| Live tutoring | `/api/session` selects `gemini-3.8-live`; the WebSocket enables audio transcription and sliding-window context compression | Gemini Live audio, text, and context tokens are billable |
| Student camera | `useCameraPreview` requests a browser camera stream for a local `<video>` preview and documents that it is never sent to the tutor | No Gemini video-input charge today; browser/device cost is local |
| Gemini tutor reasoning | `thinkEngine` uses a Flash model cascade and retrieves textbook context | Bill model input/output plus embedding query, when called |
| Textbook RAG | `textbookRag` calls `gemini-embedding-001` and Supabase vector search | Embedding tokens plus Supabase compute/storage; per-query embedding is small but usage-dependent |
| Diagram search | Image search scrapes public search/Wikipedia/Openverse/Wikimedia sources; it can ask Gemini 2.5 Flash-Lite to inspect raster candidates | No paid image-search API identified in source; optional Gemini checks cost tokens |
| Video search | Search route gathers public YouTube/Wikimedia results; no YouTube Data API key/billed API use identified | No direct per-search provider fee identified; server execution and bandwidth still apply |
| Diagram generation | `tier2DiagramRefiner` uses Gemini models for SVG refinement/generation | Model token cost per generation, variable by prompt and output |
| Quiz generation | `/api/class/quiz` generates 10 questions on a cache miss/refresh and stores the result | One generation cost per module/cache refresh, shared by cache hits |
| Flashcards | No flashcard feature/route found in `src` | Not current COGS; future generation is estimated separately below |
| Simli avatar | Server route checks `SIMLI_API_KEY` and provisions the avatar only when configured/enabled | Simli minutes plus Gemini Live cost; actual account tier determines effective fee |
| Book PDF viewer | Same-origin PDF proxy streams textbook files | No Gemini cost; hosting execution, storage, and egress can be billable |
| Payments | No active Razorpay integration found in current `src` paths/dependency search | Excluded from current code COGS; modeled below only if enabled |

The usage source code search did not find `usageMetadata`, prompt/output token counters, or a per-user model-cost ledger. Google Cloud/API billing remains the source for actual account totals until that telemetry exists.

## 3. Published AI rates used in this report

These are standard paid-tier list rates from Google’s pricing page, converted using ₹93 per US dollar. Rates may vary by account tier, region, model version, or later provider changes; check the linked price page before launch.

| Model/service | Billable unit | USD rate | INR equivalent |
|---|---:|---:|---:|
| Gemini 3.8 Live input audio | 1 minute effective rate | $0.005 / min | ₹0.465 / min |
| Gemini 3.8 Live output audio | 1 minute effective rate | $0.018 / min | ₹1.674 / min |
| Gemini 3.8 Live input video | 1 minute effective rate when actually sent | $0.002 / min | ₹0.186 / min |
| Gemini 3.8 Live input text | 1 million tokens | $0.75 | ₹69.75 |
| Gemini 3.8 Live output text | 1 million tokens | $4.50 | ₹418.50 |
| Gemini 3.8 Live input audio tokens | 1 million tokens | $3.00 | ₹279.00 |
| Gemini 3.8 Live output audio tokens | 1 million tokens | $12.00 | ₹1,116.00 |
| Gemini 3.8 Live video/image tokens | 1 million tokens | $1.00 | ₹93.00 |
| Gemini 3.8 Flash input, through 31 Dec 2026 | 1 million tokens | $0.75 | ₹69.75 |
| Gemini 3.8 Flash output, through 31 Dec 2026 | 1 million tokens | $3.75 | ₹348.75 |
| Gemini 3.8 Flash cached input, through 31 Dec 2026 | 1 million tokens | $0.075 | ₹6.975 |
| Gemini Embedding 001 input | 1 million tokens | $0.15 | ₹13.95 |
| Gemini 2.5 Flash input (text/image/video) | 1 million tokens | $0.30 | ₹27.90 |
| Gemini 2.5 Flash audio input | 1 million tokens | $1.00 | ₹93.00 |
| Gemini 2.5 Flash output | 1 million tokens | $2.50 | ₹232.50 |
| Gemini 2.5 Flash-Lite input (text/image/video) | 1 million tokens | $0.10 | ₹9.30 |
| Gemini 2.5 Flash-Lite audio input | 1 million tokens | $0.30 | ₹27.90 |
| Gemini 2.5 Flash-Lite output | 1 million tokens | $0.40 | ₹37.20 |
| Gemini 3.5 Flash input | 1 million tokens | $1.50 | ₹139.50 |
| Gemini 3.5 Flash output | 1 million tokens | $9.00 | ₹837.00 |
| Gemini 3.8 Flash TTS input text, through 31 Dec 2026 | 1 million tokens | $0.50 | ₹46.50 |
| Gemini 3.8 Flash TTS generated audio, through 31 Dec 2026 | 10 seconds effective rate | $0.00225 | ₹0.20925 |

Google currently lists Gemini 3.8 Flash input/output and Gemini 3.8 Flash TTS output rates doubling from **1 January 2027**: Flash becomes $1.50/M input and $7.50/M output; standard Flash TTS becomes $18/M generated audio tokens, or $0.0045 per 10 seconds. That makes the 2027 prices for those lines ₹139.50/M, ₹697.50/M, and ₹0.4185 per 10 seconds, respectively. Update budgets before January usage.

Source: [Google Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing). The page also lists the Gemini Embedding 001 standard input rate as $0.15/M tokens. Google’s [Live API billing guidance](https://ai.google.dev/gemini-api/docs/live-api/best-practices#pricing-billing) explains that ongoing sessions bill context across turns and that transcription adds text token usage.

## 4. Classroom cost by duration and grade

There is no provider rate difference between Class 9, 10, 11, and 12. At identical session length and usage, the model COGS is identical; subject difficulty, longer explanations, more student questions, and more tool actions increase token counts. The following is a comparable baseline for every grade.

### Scenario assumptions

- Standard spoken lesson; 40% of wall-clock time is actual student speech and 40% actual tutor speech.
- Mic/student speech is active 12, 18, or 24 minutes in 30, 45, or 60 minute lessons. Tutor generated audio uses the same number of minutes.
- Add 175 transcript text tokens per minute for each direction (student input transcription and tutor output transcription). This is a planning assumption, not a measured app average.
- Does not include context reprocessing overhead, long text answers, extra reasoning turns, diagrams, quizzes, RAG embeddings, PDFs, or hosting allocation.
- Student camera is enabled locally but not uploaded. Current Gemini video input is therefore zero.
- Simli column assumes the avatar is active for the full lesson and applies the Pro listed $0.0095/min rate, assuming included minutes are fully used. A fixed monthly plan can cost more when usage is low.

### Per-class usage baseline

| Class duration | Gemini Live media + transcript baseline | With Simli avatar for full class | If student camera were later streamed to Gemini | Streamed camera + Simli |
|---:|---:|---:|---:|---:|
| 30 min | $0.29490 / ₹27.43 | $0.57990 / ₹53.93 | $0.35490 / ₹33.01 | $0.63990 / ₹59.51 |
| 45 min | $0.44235 / ₹41.14 | $0.86985 / ₹80.90 | $0.53235 / ₹49.51 | $0.95985 / ₹89.27 |
| 60 min | $0.58980 / ₹54.85 | $1.15980 / ₹107.86 | $0.70980 / ₹66.01 | $1.27980 / ₹119.02 |

Formula for this baseline:

`input audio minutes × $0.005 + generated audio minutes × $0.018 + transcript tokens × $4.50 / 1,000,000`.

At 45 minutes, transcript tokens are `18 × 175 × 2 = 6,300`; audio is `$0.09 + $0.324`; text is `$0.02835`; total `$0.44235`, or ₹41.13855 before rounding. A future uploaded camera stream adds `45 × $0.002 = $0.09` under the effective video-minute rate. It does not apply to current code.

### Cost by grade for the same 45-minute lesson

| Grade | No avatar, current camera behavior | Simli active all 45 min | Notes |
|---|---:|---:|---|
| Class 9 | $0.44235 / ₹41.14 | $0.86985 / ₹80.90 | Same rates; actual prompt/answer length varies |
| Class 10 | $0.44235 / ₹41.14 | $0.86985 / ₹80.90 | Same rates; actual prompt/answer length varies |
| Class 11 | $0.44235 / ₹41.14 | $0.86985 / ₹80.90 | Same rates; actual prompt/answer length varies |
| Class 12 | $0.44235 / ₹41.14 | $0.86985 / ₹80.90 | Same rates; actual prompt/answer length varies |

These are media baselines, **not full-class invoice guarantees**. Persistent Live conversations can rebill prior context on subsequent turns; the exact uplift needs actual per-turn usage data. Long student questions, interruptions, larger context, and many turns can make the final total higher.

### Monthly illustration: four 45-minute classes per student

| Setup | Monthly variable AI cost | Monthly variable cost in INR |
|---|---:|---:|
| Live audio baseline only | $1.76940 | ₹164.55 |
| Live + Simli for all 180 minutes | $3.47940 | ₹323.58 |
| Live + Simli + hypothetical uploaded student camera | $3.83940 | ₹357.06 |

This illustration excludes the extra Live context effect and all other feature/hosting costs.

## 5. Cost per AI feature/action

These are example token budgets to compare features. Actual cost is the stated token count multiplied by the published model rates; the token counts are sample assumptions, not hidden measurements from production.

| Feature | Example request | USD | INR | Current/future status |
|---|---|---:|---:|---|
| One tutor reasoning turn | Gemini 3.8 Flash, 4,000 input + 1,000 output tokens | $0.00675 | ₹0.62775 | Current fallback path; add RAG embedding and any Live session costs separately |
| One RAG query embedding | 1,000 input tokens at Gemini Embedding 001 standard rate | $0.00015 | ₹0.01395 | Current model; retrieval cost excludes Supabase compute |
| Ten-question quiz generation | Gemini 3.8 Flash, 5,000 input + 3,000 output tokens | $0.01500 | ₹1.39500 | On cache miss/refresh, then cache hits reuse the generated content |
| Higher-quality 20-card deck | Gemini 3.8 Flash, 12,000 input + 4,000 output tokens | $0.02400 | ₹2.23200 | Proposed estimate only; no current flashcard feature found |
| Same 20-card deck after 1 Jan 2027 | Same 12,000 + 4,000 token budget at listed future rates | $0.04800 | ₹4.46400 | Proposed estimate; shared/cached decks amortize this across users |
| Live SVG diagram refinement | Gemini 2.5 Flash, 12,000 input + 3,000 output tokens | $0.01110 | ₹1.03230 | Example of the primary live refinement model |
| Fallback SVG refinement | Gemini 3.5 Flash, 12,000 input + 3,000 output tokens | $0.04500 | ₹4.18500 | Fallback-only example; price is materially higher |
| Non-live SVG generation | Gemini 3.8 Flash, 12,000 input + 3,000 output tokens | $0.02025 | ₹1.88325 | Through 31 Dec 2026; double this token budget’s charge from Jan 1 at listed rates |
| Image candidate inspection | Three candidates; each assumed 700 input tokens + 128 output tokens on 2.5 Flash-Lite | $0.0003636 | ₹0.0338148 | Route can inspect up to three raster candidates; image tokenization varies |
| Curriculum chapter generation | Gemini 3.8 Flash, 25,000 input + 30,000 output tokens | $0.13125 | ₹12.20625 | One admin generation example; actual chapters may invoke multiple calls and much larger outputs |
| Past-paper/question set generation | Gemini 3.8 Flash, 12,000 input + 6,000 output tokens | $0.03150 | ₹2.92950 | Planning example only; PDF/image input can increase it |
| Separate standard Flash TTS | 1 minute generated audio | $0.01350 | ₹1.25550 | Only if a separate TTS call runs; ordinary Live tutor voice is already counted in Live audio |

For the quiz example: `(5,000 × $0.75 + 3,000 × $3.75) / 1,000,000 = $0.015`. For a future 20-card deck: `(12,000 × $0.75 + 4,000 × $3.75) / 1,000,000 = $0.024` at current 2026 prices. If one generated deck is reused by 100 students, its model-generation cost amortizes to $0.00024 / ₹0.02232 per student, before storage and refreshes.

### Combined 45-minute lesson example

To make the additive costs easier to use, here is one deliberately feature-rich example. It assumes the 45-minute Live baseline above, ten separate reasoning calls, ten RAG query embeddings, one SVG refinement, one three-candidate image inspection, a quiz cache miss, and generating one new 20-card deck during that student's session.

| Component | USD | INR |
|---|---:|---:|
| Live audio + transcript baseline | $0.4423500 | ₹41.13855 |
| 10 tutor reasoning turns | $0.0675000 | ₹6.27750 |
| 10 RAG query embeddings | $0.0015000 | ₹0.13950 |
| 1 diagram refinement | $0.0111000 | ₹1.03230 |
| 1 image candidate inspection batch | $0.0003636 | ₹0.03381 |
| 1 quiz generation on cache miss | $0.0150000 | ₹1.39500 |
| 1 newly generated 20-card deck | $0.0240000 | ₹2.23200 |
| **Feature-rich total, no Simli** | **$0.5618136** | **₹52.24866** |
| Optional Simli for the full 45 minutes | $0.4275000 | ₹39.75750 |
| **Feature-rich total with Simli** | **$0.9893136** | **₹92.00616** |

This is an additive planning scenario, not a measured typical class: a cached quiz costs no new generation call, flashcards may be generated outside class and reused, and repeated Live context can raise cost beyond this baseline. If flashcards are shared among 100 learners, divide that one deck generation charge by 100 for a per-student allocation; do not charge the full deck cost to every class viewing it.

## 6. Avatar and voice costs

Simli’s published page lists monthly tiers and effective per-minute rates:

| Simli tier | Published plan/month | INR/month | Included minutes | Published effective rate | INR/minute |
|---|---:|---:|---:|---:|---:|
| Free | $0 | ₹0 | 50 | — | — |
| Hobby | $10 | ₹930 | 1,000 | $0.01/min | ₹0.93/min |
| Pro | $49 | ₹4,557 | 5,500 | $0.0095/min | ₹0.8835/min |
| Scale | $249 | ₹23,157 | 27,500 | $0.009/min | ₹0.837/min |
| Enterprise | Custom | Custom | Contract-dependent | From $0.005/min | From ₹0.465/min |

The fixed plan charge matters if included minutes are not consumed. For example, the 45-minute Pro-rate allocation is $0.4275 / ₹39.76, but a month with only one such class may still incur the $49 / ₹4,557 plan bill. Check [Simli pricing](https://www.simli.com/pricing) and the actual account contract.

The source includes a voice replication onboarding route. Google’s public voice-replication documentation does not provide a clearly separate fixed creation fee in the material reviewed here, so this report does not invent one. Inspect the project’s actual model/API bill for that operation. Do not add separate TTS audio minutes to normal Gemini Live output unless the app actually runs an independent TTS request.

## 7. Fixed monthly infrastructure and delivery

These are public plan prices/allowances, not confirmation of the project’s current account invoices.

| Service | Public plan example | INR equivalent | Variable usage to monitor |
|---|---:|---:|---|
| Supabase Pro | $25/month | ₹2,325/month | Database compute, storage, egress, auth MAU, backups, logs; current allowances/overage rates are on the pricing page |
| Vercel Pro | $20/month | ₹1,860/month | Function execution, bandwidth/egress, image optimization, build usage and overages; includes usage credit as shown on plan page |
| Supabase Pro + Vercel Pro | $45/month | ₹4,185/month | Before variable overages, support/tools, taxes, and other services |

Illustrative allocation of this $45 baseline (only if 100% of this platform cost is assigned across the listed active paid students):

| Active paid students | Fixed infrastructure allocation/student/month |
|---:|---:|
| 100 | $0.45 / ₹41.85 |
| 500 | $0.09 / ₹8.37 |
| 1,000 | $0.045 / ₹4.185 |

Use actual invoices and usage dashboards. The app streams PDFs and stores class notes/progress, so egress, object storage, database backups, and serverless execution need real measurements. See [Supabase pricing](https://supabase.com/pricing), [Supabase egress pricing](https://supabase.com/docs/guides/platform/manage-your-usage/egress), and [Vercel pricing](https://vercel.com/pricing).

Image/video search currently uses public-source retrieval instead of a configured paid search API. “No paid API fee found” does not mean zero system cost: route invocations, bandwidth, scraping reliability work, caching, and any Gemini candidate-inspection calls still consume resources.

## 8. Payment processing and margin math

No active Razorpay payment implementation was found in the current source paths searched, so payment processing is not included in today’s code COGS. If Razorpay is enabled, its published standard pricing page lists 2% plus applicable GST on the transaction fee. At an assumed 18% GST on the fee, the effective fee is `2% × 1.18 = 2.36%` of customer payment. Confirm the actual contract, GST treatment, payment method, and any current offers with the account.

For gross margin target `m`, processing fee fraction `p`, and per-class COGS `C`:

`minimum price = C / (1 − m − p)`

This assumes transaction processing is a percentage of sale price. With p = 2.36%:

| Scenario | Baseline cost/class | Price floor for 70% gross margin | Price floor for 75% gross margin |
|---|---:|---:|---:|
| 45-min Live media baseline, no avatar | ₹41.14 | ₹148.84 | ₹181.71 |
| 45-min Live + Simli at fully used Pro minute rate | ₹80.90 | ₹292.68 | ₹357.31 |
| 45-min Live + Simli + hypothetical streamed camera | ₹89.27 | ₹322.96 | ₹394.46 |

The camera scenario’s 70%/75% floor recomputed from full precision is ₹322.96 / ₹394.46. These prices are **before** fixed infrastructure allocation, support, content preparation, acquisition/marketing, refunds, discounts, taxes charged to the student, and any actual Live context overhead.

For a safer initial planning model, apply a 1.5× reserve to variable baseline and allocate the $45 monthly infrastructure example across 100 paid students (₹41.85/student/month). For four classes/month, the illustrative price floors become:

| Monthly plan usage | Buffered COGS incl. ₹41.85 shared infrastructure | 70% margin floor | 75% margin floor |
|---|---:|---:|---:|
| Four 45-min classes, no Simli | ₹288.68 | ₹1,044.43/month | ₹1,275.09/month |
| Four 45-min classes, Simli every class | ₹527.23 | ₹1,907.48/month | ₹2,328.74/month |

These are scenario floors, not a recommended final plan price. The 1.5× reserve is a chosen budgeting buffer, not a provider tariff.

Source: [Razorpay pricing](https://razorpay.com/pricing/).

## 9. What to measure to turn estimates into exact per-student COGS

Add a server-side usage record for every model/provider operation with:

- account/student ID, class/session ID, feature name, request ID, timestamp, environment, region;
- provider and exact model version/fallback used;
- input/output tokens split by text, audio, image/video, cached tokens, and thinking tokens where exposed;
- input/output audio seconds, video frames/seconds, and context/cached-content identifiers;
- retry count, cache hit/miss, success/error, and any provider-reported cost/usage SKU;
- Simli active seconds and billed plan/minutes;
- database rows/bytes, storage and egress attribution where measurable.

At month close, compare app-level records with Google, Simli, Supabase, Vercel, and payment-provider invoices. Report per-feature, per-class, and per-grade distributions (median, 90th percentile, maximum), since one mean can hide unusually long classes. Apply pricing buffers to a high-percentile class cost, not just the average.

## 10. Bottom line for deciding prices

- Current camera preview: **₹0 Gemini video COGS**.
- A 45-minute class media baseline: about **₹41.14 without Simli** or **₹80.90 with a fully utilized Simli minute allocation**, before Live context overhead and other features.
- A 20-card higher-quality generation scenario: about **₹2.23 per deck at current 2026 Flash rates**, or **₹4.46 at the listed 2027 rates**, then amortize across learners if the same deck is shared.
- Classes 9–12 do not have separate AI price rates; actual costs differ with usage, lesson length, and feature adoption.
- Do not publish an “exact COGS per class” from these estimates until per-turn usage and provider invoices are collected. The real exact cost will come from usage logs reconciled to the billed account.

