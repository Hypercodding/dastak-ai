# Dastak AI

## 1.1.13 audit-fix candidate (not deployed)
Fixes every finding of the 19 Dec 2026 audit. See CHANGELOG-1.1.13.md for the full list, the behaviour changes and the decisions still open. In short: Urdu fractions (سوا لاکھ، ڈیڑھ ہزار، ساڑھے تین سو), Roman Urdu 21–99 and "1.5 hazar" are counted exactly; "سورہ تین" is Surah At-Tin; dashes, emoji and bold no longer block reports; a known Surah name alone counts as one, a zikr name alone asks for its count; lists in any order, "تمام سورتیں", shared and "3-3 بار" counts work; voice-note chat gets no reply; the voice number confirmation survives a "جی" in between; a report during the /reset confirmation no longer cancels it; one bad message can no longer stop the queue; replies are one-line receipts by default (REPLY_MODE=full restores the full list).
A small, single-group WhatsApp recitation record keeper for Dastak. It is a deployable TypeScript worker, not a website. Uses Baileys 7.2.3, PostgreSQL, OpenAI (only message extraction/transcription), and FFmpeg. Node.js 24+, Docker and Railway supported.

## 1.1.12 member reporting candidate (includes 1.1.11 audit fixes)
Current group admins can send /members in Dastak for the current week's detailed member-wise contribution report, or /members last for the previous archived session. Reports are sent **only to the requesting admin's private WhatsApp chat** with a generic acknowledgement in the group. Private delivery re-checks current admin status and never falls back to the group. If a private DM fails, the request can be repeated. Longer reports are split into numbered pages. The group totals and weekly reset are unchanged by a report request.

Each member section includes only nonzero recorded zikr, Surah, para and Quran readings plus the number of valid reading reports. A current-week section lists current members with no recorded reports; archived reports do not assume that current members belonged to the previous week. Edits, linked voice confirmations, deletions, duplicate IDs and admin undos follow the original event contribution ledger. Seed totals, legacy unassignable amounts and absolute admin corrections are shown separately as an unattributed signed difference; they are never assigned to the admin who entered them. Previous recorded contributions may be attributed from the existing ledger, but display names may be unavailable. Current WhatsApp roster aliases and future encrypted push names help identify readers; missing names fall back to a masked phone suffix or pseudonymous short code. Identical display names are disambiguated, not merged.

New migrations add encrypted actor display names to the event ledger, an index for week queries, and private recipient actor hashes/discard status to the outbox. Private report bodies use authenticated encryption; the body is cleared after successful delivery or abandonment. No phone numbers are stored by the new report code. Members should be informed that the bot tracks recorded individual contributions for admin review. Names in reports are WhatsApp-provided names, not verified legal names. No additional OpenAI calls are needed.

No deployment has been performed for this candidate. Actual end-to-end WhatsApp DM delivery and PostgreSQL integration still require isolated testing.

## 1.1.11 audit candidate
See TEST_RESULTS.md for the audit and verification limits. Exact known reports take the deterministic path; unresolved names use constrained OpenAI fallback. Clear marked Surah and Qul-set voice reports with no quantity default to one only when both interpretations agree. Other uncertain voice quantities are not invented. Multiple independent clauses and numbered Surahs retain their own quantities. The fixed list and existing stored totals are unchanged by the code update. Do not deploy this candidate without the group owner's approval.

## Read before connecting
- Baileys is unofficial and not endorsed by Meta. Protocol changes, restrictions, or loss of the WhatsApp number are possible. Use a dedicated SIM, not a personal WhatsApp account. Do not use bot to send spam or message others outside Dastak.
- Tell members before enabling: their recitation text that needs AI interpretation and voice notes are sent to OpenAI for processing. Pending text and WhatsApp media references are encrypted at rest in the durable inbox, and removed after processing. Downloaded audio is processed in memory, not retained by the application. Message IDs, pseudonymous sender hashes, per-message contributions, structured changes and formatted records remain in the database. Review your OpenAI account's data controls and applicable privacy expectations.
- A **single worker** is required. An advisory lock refuses concurrent workers. Keep the database and auth key backed up, and keep the Railway project and logs private. QR/pairing codes and the auth key are sensitive.
- The app starts in discovery/setup mode and will **not automatically import the example counts**. Seed your newest totals before normal operation.
- The bot does NOT try to detect group calls or automatically reset at a fixed clock time. The admin confirms after Saturday Nashist ends (Pakistan time). This also permits a delayed Nashist. Counts are archived, not destroyed.

## 1. Railway setup (recommended)
1. Extract this ZIP and create a **private** Git repository. Commit the project (including hidden config files, package-lock.json, Dockerfile and railway.toml). Do not commit .env, credentials, database dumps, or session data.
2. Create a Railway project and add a PostgreSQL service (New → Database → PostgreSQL). Ensure persistent database storage/backups are enabled. A paid persistent worker plan may be needed. Do not expose the bot service or database to the public internet.
3. Deploy the Git repository as a new service in that same project. Railway detects the provided Dockerfile. Set one replica, restart on failure. The service needs no HTTP endpoint, port, custom domain, or web dashboard.
4. Set these **bot service** environment variables:
   - DATABASE_URL = ${{Postgres.DATABASE_URL}} (replace Postgres with the actual database service name; select the private-network reference)
   - AUTH_ENCRYPTION_KEY = a base64-encoded random 32-byte key. Generate it locally:
     ```sh
     node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
     ```
     Keep the same secret across redeployments. Changing it prevents session decryption.
   - OPENAI_API_KEY = your real key (not required in discovery mode, required afterward)
   - DISCOVERY_MODE = true
   - DASTAK_GROUP_ID = leave empty for now
   - OPENAI_MODEL = gpt-4.1-mini (optional)
   - TRANSCRIPTION_MODEL = gpt-transcribe (optional)
   - PAIRING_PHONE = optional, your dedicated account number including country code, digits only (e.g. 923XXXXXXXXX). If unset, QR linking is used.
5. Register the new SIM in the official WhatsApp mobile app and have a Dastak admin add the account to the group. Make sure members can send messages and the bot can post. Deploy the worker.
6. View **private** Railway deployment logs. Use WhatsApp → Linked Devices → Link a Device. Follow the QR or phone-number linking workflow. The pairing code/QR is short-lived; keep all logs private. If you cannot scan the QR in logs, use the phone-number pairing workflow or pair locally with the same database/key while the Railway service is stopped.
7. When the worker connects, discovery mode prints participating group names and IDs. Find the actual Dastak group and copy its exact ...@g.us ID. If it was added afterward, redeploy discovery mode to list it.
8. Set DASTAK_GROUP_ID to that exact ID and DISCOVERY_MODE=false; deploy. The worker now processes only that group. It deliberately ignores other groups, private messages, its own posts, history sync and non-text/non-audio events. No database auth files or additional worker volume are required; session keys are encrypted in Postgres.
9. In Dastak, send /help to confirm bot replies. Do the initial seed.

Railway docs: https://docs.railway.com/builds/dockerfiles and https://docs.railway.com/databases/postgresql.

## 2. Initial seed — latest totals required
The data folder has:
- seed-template.txt — the exact canonical list with zero counts and the three optional blanks.
- example-old-totals.txt — the original sample totals you supplied, only for reference/testing, **never automatically used in production**.

In the group, a current admin can send /template, copy its full list, replace only numbers with the latest cumulative values and post it with /seed as the first line. Alternatively reply to the full, exact formatted latest list with /seed.

The import requires all 143 non-empty lines, the exact Urdu names and order and valid nonnegative integer counts; whitespace at the ends of lines is tolerated. Optional blanks (دعا جمیلہ، پارہ، قران پاک) may be left empty or filled. The seed is accepted **once** only, to prevent accidental overwrites. If the latest group list has different spellings, first transfer the numbers to /template. The bot replies with the full imported list. Check it carefully before accepting new readings. To correct an individual number afterward, use /set.

Example (abbreviated; actual /seed needs all lines):
```
/seed
بسم اللہ الرحمن الرحیم=100
اسماء الحسنی=5
...
114. سورۃ الناس=12
```

## 3. Daily usage
Members can send normal reports:
```
درود پاک 500
اللہ الصمد 100
پہلا کلمہ 200
```
or
```
سورۃ سبا 1
سورہ المومنون ۔1
سورہ فاطر
```
Each valid report becomes a single transaction, and the whole original list (Azkar + Durood + Para/Quran + all numbered 114 Surahs) is posted immediately. Only matching counters increase. A clear standalone Surah or explicit report without a count means one; conversational praise is not a report. Special Durood and overlapping Azkar are distinct. The direct parser recognizes Arabic/Urdu digits, Urdu/English/Roman Urdu number words, South Asian quantities and common aliases; OpenAI handles free-form Urdu/Roman Urdu/English, including written quantities and voice transcription. Unknown spellings are given ranked, advisory spelling candidates and the complete known catalog; AI resolves semantics, not just string distance. For single-line reports with one explicit numeric quantity, server validation rejects any model-proposed count that differs from the written number. It cannot change canonical labels or template layout. Clear ranges such as “surah baqra sa la kr surah yaseen tk 1 bar” increment every Surah from #2 through #36 inclusively. Legitimate new zikr names (e.g. استغفار) are appended to the Azkar section, reused across alias variants, and retained with zero counts after reset. The original 143 entries and ordering are preserved.

Voice notes: send up to 3 minutes (10 MB maximum). The default bilingual transcription model receives original Ogg/Opus audio and a separately processed WAV with neutral Urdu/Arabic language hints. These two passes are correlated evidence, not independent proof. Legacy transcription models remain configurable. Both transcripts must support the same actual quantity. Independent names are matched first; a constrained joint name-only AI fallback can reconcile alternate transcription spellings for a single recitation when both transcripts explicitly support the same count. If both independently identify one name but the amount is missing or disputed, the bot shows the understood name and asks the original sender for a number within five minutes, without adding anything yet. Only the immediately preceding unresolved voice report by that sender in the same week is eligible; a later isolated number cannot count twice. For an unclear name, the bot asks for both the name and amount in writing. A missing or disputed voice quantity never defaults to 1. On numeric confirmation, the voice and reply are linked to one contribution, so deleting either reverses it once and editing the numeric answer replaces it. Only the structured pending candidate is stored, not raw transcripts or audio. This reduces errors, increases voice API usage, and can reject legitimate but unclear audio; incorrect recognition remains possible.

Forwarded messages and long copied cumulative lists are not added automatically, to reduce double counting. A member who intends to submit a genuinely new report can type /add followed by the report. Multi-line full-snapshot imports use /seed only. Messages wishing someone well or asking questions are usually ignored; ambiguous reading reports receive a short clarification prompt. If the bot explicitly displays an understood voice name and asks only for the count, send a number as your next message within five minutes or quote the original voice note. Otherwise send the full name and count.

### Message edits and deletion
- Edit a report in the same original WhatsApp message, rather than sending a second report. Its original contribution is replaced, not added again. Example: Fatiha 100 plus another member's 5 becomes 15 if the first member edits 100 to 10.
- Delete for everyone reverses that sender's latest recorded contribution (15 becomes 5 in the example). Delete for me is not a group correction. If the explicit revoke arrives before its report, the later report is suppressed.
- The original sender's identity, message ID, latest edit version, current week and previous contribution are checked. Duplicate edit and revoke notifications are deduplicated. Editing to the same value makes no further change. A clearly edited report with the same single item and a count of 0 cancels that contribution; ambiguous edits preserve the existing contribution and request clarification.
- Multi-item and changed-name edits replace the entire original report. Deleted reports cannot be edited to add their counts again. Editing/deleting historical administrative commands has no effect on counts.
- A past archived week is not automatically changed. An admin deleting a different member's report does not automatically reverse it; use /check and /set if a correction is needed. If an admin previously set/undid a relevant count, automatic subtraction is blocked because the historic contribution may no longer be represented in the total.
- Revoke or edit delivery depends on WhatsApp/Baileys. Old edits/deletes that happened before this version was deployed cannot be guaranteed to be recovered. Review /total and use /set to reconcile existing discrepancies before starting the live week.
- Editing a normal report or /add report is supported; edited admin commands are never executed. A repeated new message with a different ID is a separate report.

## 4. Commands
| Command | Permission | Behavior |
|---|---|---|
| /help | anyone | Shows commands |
| /total | anyone | Full current totals |
| /last | anyone | Full archived totals from last completed week |
| /add درود پاک 100 | anyone | Explicit new recitation report |
| /template | admin only | Copyable zero template (does not change state) |
| /seed | admin only | First-time exact latest-total import, as reply or inline |
| /set درود پاک=500 | admin only | Set the absolute count to 500, not +500 |
| /set surah_036=10 | admin only | Set by canonical ID |
| /check | admin only | Reply to original report to inspect its recorded contribution and status |
| /undo | admin only | Reply to original count message; allowed only if none of its affected records have subsequently changed |
| /reset | admin only | Request reset after Nashist |
| /reset CODE | same admin | Confirm within 10 minutes, if counts are still unchanged |

Admin status is verified from fresh WhatsApp group metadata at execution (including LID and phone identifiers). If verification fails, mutation is denied. Correct records with /set rather than trying to issue natural-language corrections; ambiguous corrections never directly modify totals.

## 5. Saturday Nashist (weekly reset)
1. Group members submit final counts before the call ends.
2. The admin sends /total and reviews the whole list.
3. After Nashist ends, admin sends /reset.
4. Bot returns a private-project operational confirmation code in the group. Only the same verified admin can confirm it.
5. Admin sends /reset CODE within 10 minutes. If any counts changed in the meantime, request a new code. The operation archives the current list with timestamps and starts a fresh week in one database transaction.
6. Bot posts the new full list immediately: numeric entries now show 0; the three optional blank entries return to blank. /last retrieves the previous complete list. The database retains all older week snapshots and audit changes.
Do not send reset twice for the same meeting. There is no timer-based reset or automatic call tracking.

## 6. Run locally first
Install Node.js 24+, PostgreSQL (or Docker), and FFmpeg (macOS: brew install ffmpeg; Linux: use package manager). PostgreSQL client tools also needed for local backups.
```sh
cp .env.example .env
docker compose up -d postgres
npm ci
# Update .env with generated auth key and OpenAI key, and DISCOVERY_MODE=true
npm test
npm run check
npm start
```
If you run locally using the Railway database, stop the Railway worker first, connect only via a temporary secure PostgreSQL public connection (Railway DATABASE_PUBLIC_URL or tunnel), and remove exposed access afterward. Prefer separate dev and production databases. Do not share auth credentials between unrelated accounts.

To run real database tests use a **separate disposable DB** (the integration test deletes test auth rows):
```sh
TEST_DATABASE_URL=postgresql://... npm test
```
Never point TEST_DATABASE_URL at production.

## 7. Storage, backups, and operations
- SQL tables are created at startup. Counts and audit events are stored in PostgreSQL. Unique group/message IDs prevent repeated increments even after restart.
- Transactions lock the active state row. No AI arithmetic is trusted; the backend validates and increments integer deltas. Updates, audit entry and response outbox are committed together.
- Incoming WhatsApp messages are immediately persisted in an encrypted PostgreSQL FIFO inbox by group/message ID, independently of AI extraction and outgoing replies. A processing failure retains the row for retry; after a committed/ignored event it is deleted. Replayed events cannot increase totals twice, even for identical text sent separately by different users. A worker crash before inbox persistence or WhatsApp failing to deliver a report still requires reconciliation.
- A persisted outbox retries sends when connected, in order. If WhatsApp accepted a message before the worker crashed but the DB did not mark it delivered, the *response* may be sent twice; the count will not be incremented twice.
- Do not delete the database. Enable automatic scheduled backups on the Railway PostgreSQL service (check your plan/volume settings), and test restoring them. The archive created on reset is not an independent database backup.
- Optional manual backup: run npm run backup -- ./backups/dastak.dump on a trusted machine with PostgreSQL client and a compatible pg_dump version. This includes the encrypted authentication rows; treat the dump as sensitive. Store AUTH_ENCRYPTION_KEY separately in a secret manager. Restore with pg_restore into a separate DB and verify before switching production. Never automatically overwrite production.
- If account is unlinked or session is replaced, stop the worker; verify dedicated WhatsApp account and unlink obsolete device on phone. Run npm run relink -- --confirm with the correct DB URL from a trusted admin terminal (requires exclusive DB lock). This clears only auth rows. Start discovery mode and pair again; recitation history remains.
- Baileys reconnects transient errors with exponential backoff. Logged-out/forbidden/replaced sessions stop reconnecting to prevent account churn. Inspect private logs after any interruption.
- WhatsApp notify events and recent offline append deliveries within 30 minutes and the current seeded week are accepted; history sync stays disabled, and offline administrative commands are never replayed. WhatsApp may not redeliver every offline or uncommitted message, so missing reports require reconciliation. Check against the group before reset and use /add or admin /set. Explicit edit and revoke events are queued and reconciled as described above; missed events are not guaranteed to be recoverable.
- A valid message is answered as soon as processing and send finish; voice transcription or API errors may delay it. Queue and outbox preserve ordering. Full-list replies are long by design; warn members about chat volume.
- The worker is only a recitation tracker. No external tool-calling agent, admin dashboard, fixed-clock reset, or participant leaderboard is required.
- For deployment, use private logs, limit OpenAI spend via account project budget/alerts and monitor database usage. Rule-based parsing avoids many model calls but ambiguous/chat messages may still need AI classification. Check current model pricing and availability in your account.
- No secrets are included. A dedicated WhatsApp Business account has been linked and basic test-group replies verified in Railway; real voice and free-form OpenAI matching still require live acceptance testing. The included tests exercise deterministic extraction, mocked OpenAI API/FFmpeg, integration test definitions for PostgreSQL concurrency, reset, permissions, storage, edits and deletion. See TEST_RESULTS.md for what actually ran.

## Project map
```
src/catalog.ts     Fixed canonical Urdu template, aliases, validation
src/extraction.ts  Fast parser, structured LLM extraction and voice transcription
src/db.ts          Atomic transactions, audit trail, archive and outbox
src/auth.ts        AES-256-GCM encrypted PostgreSQL Baileys auth store
src/commands.ts    WhatsApp commands
src/config.ts      Required environment configuration
src/index.ts       Single WhatsApp gateway and inbox/outbox pumps
src/inbox.ts       Encrypted durable inbound message codec and replay
src/voice.ts       Spoken count normalization and dual-transcript verification
src/matching.ts    Advisory spelling candidates for AI fallback
src/numbers.ts     Shared multilingual count normalization
src/edits.ts       Exact per-message contribution replacement
src/receipt-policy.ts  Receipt and week-boundary validation
scripts/           Backup/relink commands
data/              Sample and clean seed templates
test/              Unit and integration test suites
```

References: https://baileys.wiki/ ; https://platform.openai.com/docs/guides/structured-outputs ; https://platform.openai.com/docs/guides/speech-to-text.

### Voice recognition correction (1.1.6 candidate)

The user subsequently clarified that the intended phrase ended in **قدیر**, not **حفیظ**. Both are distinct devotional entries; neither is an alias of the other. For audio from this confusable family, even agreement between both passes requires explicit typed confirmation of the entire name and quantity. A bare number cannot confirm a previously suggested incorrect ending. This is a conservative safeguard, not a claim of improved acoustic recognition.

Similarly, **یا محیی** (including Roman Urdu `ya muhayyu`, `ya muhyi` and Urdu `یا محیو`) must be counted separately from **یا حی** and **یا حی یا قیوم**. Exact known variants are matched deterministically, including a standalone typed `یا محیی` (count 1), explicit written amounts and recognized spoken amounts. An existing mislabeled historical alias is not allowed to override these distinct names. Existing totals are not rewritten automatically.

### Bilingual audio recognition (1.1.8 candidate)

Set `TRANSCRIPTION_MODEL=gpt-transcribe`. The two speech recognition passes now use a neutral Urdu prompt and explicit Urdu + Arabic language hints together; the original WhatsApp Ogg/Opus recording and a speech-paced PCM WAV are submitted to the same newer model. On the actual 19 Dec voice note both produced the Hafiz ending and Urdu count (100), but the user later clarified that Qadir was intended. On the 18 Dec clip neither reliably captured the count. Reports from this confusable family now require the exact name and amount in writing. This is not two independent models and agreement cannot guarantee accuracy. A trailing punctuation mark after a recognized extra zikr is not part of the saved name. Do not enable diagnostic audio logging for normal group traffic.


### Original group-message formats (1.1.9 candidate)

Examples recognized without an AI call: `سورہ الکوثر۔ ۱۱`, `سورہ اخلاص۔ ۱۱`, `Pahla kalma 52,500` (aliases include Pehla/Pahla Kalima), mixed Arabic/Persian numerals and comma groupings. An isolated number is not a report unless it resolves the same sender's eligible pending voice-name clarification. Pasted WhatsApp timestamp/sender exports and cumulative summaries are historical, not additional readings. A truncated cumulative list cannot be used with /seed; obtain the complete current 143-entry list before seeding. Synthetic integration tests do not alter any real group totals.


### Voice Surah ranges (1.1.10 candidate)

A completed, exact range such as `سورہ بقرہ سے سورہ ناس تک` or `surah 2 to 114` with no stated quantity means one reading per Surah, including both endpoints. Both transcriptions must deterministically yield the same full contributions; an explicit one is compatible with an omitted range count, but an inconsistent larger count is rejected. The 113 Surahs in 2–114 each increase once; Fatiha and unrelated Azkar do not change. The endpoint numbers are not quantities. Unknown/mismatched/incomplete ranges, reversed endpoints, invalid quantities, plans and questions are not auto-counted from voice. If the member reports several readings in one note, any non-range item still needs a reliable explicit amount. This range-specific default does not alter the existing confirmation flow for other name-only voice reports. The audio recognition itself is not guaranteed.
