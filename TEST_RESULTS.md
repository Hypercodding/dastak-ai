# Dastak AI 1.1.13 — audit-fix candidate, NOT deployed

- Fixes every finding of the 19 Dec 2026 audit (CHANGELOG-1.1.13.md).
- **Verification:** `tsc --noEmit` clean. `npm test` with a disposable local PostgreSQL 16 (`TEST_DATABASE_URL`):
  **99 tests, 99 passed, 0 failed, 0 skipped** — the 81 existing tests (including the 7 PostgreSQL tests, run for the
  first time) and 18 new regression tests in `test/v1-1-13-audit-fixes.test.ts`.
- Five existing assertions were changed on purpose because the behaviour they pinned was an audit finding (dash
  separator, zikr without count, ASR question mark, reset during confirmation, voice-answer window start). Each change
  is commented in the test.
- Not exercised: real WhatsApp delivery, real audio, live OpenAI answers, `index.ts` end to end.

# Dastak AI 1.1.12 — member reporting candidate, NOT deployed

- Added admin-only /members and /members last (also /segregation). User explicitly selected delivery only to the requesting admin's private WhatsApp chat.
- Member reports are calculated from original event contributions and trusted phone/LID aliases, not AI and not new counters. Signed unallocated differences reconcile seed and admin adjustments to group totals. No current-week or prior-week count is changed by reading a report.
- Encrypted authenticated actor names and private report outbox payloads; verify live admin membership and destination before each private send. Nonadmin attempts fail without querying member contributions. Report messages never fail over to the public group; normal group count replies retain priority. Large reports paginate, and delivered/discarded private report bodies are cleared.
- **Verification:** TypeScript check passed; 81 tests, 74 passed, 0 failed, 7 skipped. New tests include member attribution, current/archive separation, 100-report aggregation, alias merging, edits/deletes/undo/voice confirmations, identity collision/name fallback, signed unattributed balances, encryption binding, revoked admin rejection, pagination, and mocked authorized/unauthorized database handler execution. One new PostgreSQL integration test covers actual query/schema/outbox/period behavior along with the six existing database tests; all seven skipped because no isolated TEST_DATABASE_URL was available. Actual private WhatsApp message delivery was not exercised. Previous 1.1.11 audit candidate fixes included.
- Existing Railway deployment, group counts, authentication and configuration were not changed.

# Dastak AI 1.1.11 — audited local candidate, NOT deployed

## Comprehensive edge-case audit (1.1.11)
- TypeScript check passed. Full suite: **72 tests, 66 passed, 0 failed, 6 skipped**. Five new regression groups exercise dozens of message variants and intentionally incorrect mocked AI responses. Existing fixtures replay the supplied original group chat and simulate 100 distinct simultaneous reports plus 20 redeliveries.
- Exact numbered Surah reports distinguish the ordinal from the count; clear missing-count marked Surahs and Qul sets may contribute one per item after agreeing voice interpretations. Ambiguous quantities and different endpoints are not guessed. Explicit counts remain authoritative.
- Multiple reports joined by Urdu/Roman Urdu/English conjunctions, completed reading phrases, and English scale quantities with “and” have deterministic handling. Known clauses and AI-interpreted unknown clauses are merged atomically; disagreement does not partially change totals. Direct voice parsing checks each clause independently before merging.
- Constrained AI fallback retains single-report explicit counts, defaults a genuinely unnumbered single report to one, verifies multi-quantity evidence before merging, and may not change known range endpoints or quantity, substitute a single Surah for a range, or turn a marked Surah into a new zikr. /template now enforces the admin-only policy documented in help.
- Existing protections reviewed: exact aliases before AI, protected zikr distinctions, validated dynamic labels, snapshot/forward/self suppression, bounded offline recovery, durable encrypted FIFO inbox, transaction/row lock, message ID deduplication, edit and delete contribution ledger, admin override conflicts, sender-bound voice confirmation, reset token bound to actor/revision, archived weekly totals, persisted WhatsApp session, and one worker lock.
- **Limits:** Six DB integration tests were not executed because no isolated TEST_DATABASE_URL was available; production DB was not used for tests. Actual new WhatsApp audio and live OpenAI extraction were not exercised in this audit; mocked ASR/model outputs cannot prove recognition accuracy. Unknown/ambiguous speech, especially Qadir/Hafiz, may need clarification. Both ASR passes can make the same mistake. Unknown voice-range endpoints remain conservatively rejected. Partial pasted totals can resemble fresh individual reading reports; exact duplicate IDs are suppressed but two intentionally separate identical reports count twice. If WhatsApp delivery succeeds and the worker crashes before recording delivery, an identical reply may be resent; the underlying recorded count remains idempotent. Sequential queue processing may delay replies during bursts or API outages. Baileys remains unofficial and may disconnect. Do not claim perfect end-to-end reliability.
- No Railway deployment, production configuration change, group messages or count mutations performed in this audit. Candidate is ready for staging after explicit deployment approval.

## Previous 1.1.10 findings (deployed before this audit)

## Voice Surah range without explicit quantity (1.1.10)

User reported that a spoken Baqarah-to-Nas range without a number was rejected, but the same range with one explicit repetition was counted. Reproduced with mocked ASR transcripts locally: v1.1.9 extracted 113 Surahs correctly in text but the voice verifier rejected absence of a numeric token. Actual audio from the screenshot was not supplied; acoustic recognition itself is not verified.

- A complete, exact range from Surah 2 through 114 now increments 113 Surahs by one if both transcript interpretations agree. A missing quantity and explicit one are compatible. Explicit quantities multiply each member, not the whole range as a single item.
- Numeric endpoints are canonical Surah ordinals, not quantity evidence. Reversed/out-of-range/endpoints or differing numbers, missing endpoints, questions, future or negative readings, and ambiguous quantities are rejected; no bare-number confirmation for an unresolved range.
- Supports common Arabic/Urdu/Roman variants, ASR punctuation/newline wraps, completed-reading phrases, leading count with unit, trailing counts, same-start/end, and mixed non-range reports with independent explicit quantities. Unrecognized range pronunciations/endpoint names are clarified rather than guessed by general AI. Text-only unknown aliases can still use the existing constrained AI fallback.
- Other name-only voice reports retain the pre-existing confirmation policy. The demonstrated Hafiz/Qadir safety gate is unchanged.
- Six new regression test groups cover dozens of exact, invalid, ambiguous, mixed and conflicting transcripts, plus count application and simulated edit/revoke. TypeScript passed, 67 total tests, 61 passed, 0 failed, 6 PostgreSQL integration tests skipped (no disposable DB). No changes deployed and no production counts modified.

## Previous candidate (1.1.9)

## Original conversation replay (1.1.9)

Real message content supplied by user, sender names omitted. The historical summary is truncated at Surah 18. All tests use local fixtures, not the production group.

| Message | Expected and observed result |
|---|---|
| `۱۱` | No contribution when no prior pending voice-name confirmation exists |
| `سورہ الکوثر۔ ۱۱` | Surah 108 +11 |
| `سورہ اخلاص۔ ۱۱` | Surah 112 +11 |
| `Pahla kalma 52,500` | First Kalima +52,500; added deterministic spelling alias |
| Original cumulative summary ending at Surah 18 | Ignore as historical snapshot; do not seed or add |

- Simulated replay from zero: Surah 108=11, Surah 112=11, First Kalima=52,500; all other items unchanged. Exactly three responses, each renders 143 fixed entries including all 114 Surahs. The bare number is not interpreted without a pending voice report.
- With all five IDs delivered twice, only three original readings count. A distinct new message ID remains eligible as a new reading. Encrypted inbox replay and count math are exercised locally, not against live PostgreSQL.
- 20 deterministic spelling, script, punctuation and numeric variants, multi-line submissions, invalid quantities, truncated seed rejection and pasted WhatsApp export detection pass.
- Synthetic seeded baseline and later edits/deletes preserve unrelated totals. These starting values are illustrative, not verified group totals.
- TypeScript check passed. Full suite: **61 tests, 55 passed, 0 failed, 6 PostgreSQL tests skipped** (no disposable database configured). One new database integration test is ready to run with TEST_DATABASE_URL. The separate pending Muhyi acoustic test remains outstanding.
- No live Railway deployment, configuration change or production count mutation.

## Previous candidate findings (1.1.8)

## Findings
- User reports that the intended phrase ends in Qadir, not Hafiz. Earlier acoustic diagnostic outputs were not ground truth: both newer model passes could produce Hafiz while the speaker intended Qadir.
- Screenshots show Roman Urdu “ya muhayyu 100 bar”, rejected Urdu “یا محیی 1” and bare “یا محیی”, and other rejected audio reports. Logs show that the Roman Urdu test created a custom item; the label cannot be verified from the logs or the truncated list.
- The latest actual Muhyi voice note was not available locally. Its acoustic output has not been verified. Local tests use representative transcripts, not that audio.

## Fix
- Separate deterministic protected dynamic names for Muhyi, Hayy, Qayyum, the Qadir-ending expression and Hafiz-ending expression. The fixed list is preserved.
- Explicit source-name validation rejects known cross-name substitutions, including contaminated historical aliases. Ambiguous duplicate custom items require manual correction rather than silent merges.
- The demonstrated confusable audio family requires the full intended name and count in text, even when both ASR passes agree. Bare numbers cannot resolve that family.
- The other voice confirmation and admin workflows remain unchanged. Existing totals are not automatically corrected.
- Local TypeScript check passed; 55 tests, 50 passed, 0 failed, 5 PostgreSQL integration tests skipped (no disposable database). No new live API or WhatsApp end-to-end test was run.
- No production deployment, configuration change, or database mutation. Await explicit approval before deploying.
