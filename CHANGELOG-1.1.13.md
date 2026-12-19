# Dastak AI 1.1.13 — audit fixes (candidate, NOT deployed)

Branch: `fix/v1.1.13-audit` (on top of 1.1.12 as received). Every item below has a regression test in
`test/v1-1-13-audit-fixes.test.ts` unless marked otherwise.

**Verification:** `tsc --noEmit` clean. `npm test` with a disposable PostgreSQL 16: **99 tests, 99 passed, 0 failed,
0 skipped** (81 existing + 18 new). Not tested: real WhatsApp delivery, real audio, live OpenAI answers. The gateway
(`index.ts`) changes are type-checked but have no unit tests (the file connects to WhatsApp when imported).

## Wrong or lost counts (critical)

| # | Before | After |
|---|---|---|
| C1 | "سورہ تین" / "Surah Teen" counted as Aal-Imran (#3) | Surah At-Tin (#95). "تین قل" / "teen qul" still means the three Quls; "surah 3" still means #3 |
| C2 | سوا لاکھ, ڈیڑھ ہزار, ڈھائی ہزار, ساڑھے تین سو, pachees hazar, 1.5 hazar: rejected or undercounted (AI pinned to the partial number) | Parsed locally: 125,000 · 1,500 · 2,500 · 350 · 25,000 · 1,500. Also پونے دو سو (175), سوا دو سو (225), Roman Urdu 21–99, decimals with any scale (1.5 hazar, 2.5 lakh, ۱٫۵ ہزار). An unknown fraction word (آدھا) now asks instead of pinning the AI |
| C3 | A copy of the full list, or a member's 20+ line `name = 1` list, ignored silently; `/add` refused the long list | Copy of the bot's list: reply "یہ مکمل فہرست ہے…" (still not counted). A member's own long list is now a normal report (also with /add). Detection now looks for the catalog's own labels, not just "20 lines with =" |
| C4 | Voice-note number lost if the member sent "جی", chat, or got a clarification in between; window started at the voice note's timestamp; expiry silent | The member's latest *pending voice* is found regardless of chat in between (their own later report still supersedes it). Window runs 5 min from when the bot asks. "جی 100", "100 بار پڑھا", "ok 100" accepted; a lone "سو" is not. A recent expiry is explained once |

## Operations and deployment (high)

| # | Before | After |
|---|---|---|
| H1 | "درود پاک - 500", "Darood-100", "Surah Mulk - 1", "3-3 بار", "3،3 بار" rejected | Dash between name and number is a separator. "x-x بار", "x،x بار", "x x بار" = each item gets x. "درود پاک -500" (minus attached to the number) still asks, with a specific reply |
| H2 | One failing message blocked the inbox forever | Non-connection failures are counted per row; after 3 the row moves to `dastak_inbox_dead`, the group gets a short "please resend" notice, and the queue continues. Database/connection errors still retry without counting |
| H3 | Any report between /reset and /reset CODE cancelled the code | Members' reports no longer cancel it. They were sent before the week closed, so they are archived with that week, and the reset reply says how many arrived late. Same admin, 10-minute expiry and one-time use are unchanged |
| H4 | Full 143-line list after every report; /total unlimited | Default `REPLY_MODE=receipt`: one line per changed item, e.g. `درود پاک +500 (کل: 4,59,171)`, max 8 lines, plus "مکمل فہرست: /total". Seed and reset still post the full list. `/total` from a non-admin within 2 minutes of the last one gets a short pointer. `REPLY_MODE=full` restores the old behaviour |
| H5 | Railway: code in env vars, apt/npm on every boot, public domain, leftover DIAG/pairing variables, 3 restart retries | **Not changed by me** (needs your go-ahead). Steps in DEPLOY-1.1.13.md |

## Text reports (medium and follow-up)

- Shared count: "سورہ فلق اور سورہ ناس 3 بار" → each 3, "سبحان اللہ اور الحمدللہ 33 بار" → each 33, when all names are the
  same kind (all Surahs or all zikr). Mixed kinds ("درود پاک اور سورہ اخلاص 11 بار") now ask instead of adding درود +1.
- Name only: a well-known Surah name alone (ملک، یس، Fatiha، اخلاص، Mulk…) = 1. Person-like names (محمد، مریم، یوسف،
  ابراہیم، نوح) are not counted alone. A zikr name alone, or "میں نے درود پاک پڑھا ہے", asks for the count (it used to
  add 1). Praise alone (سبحان اللہ، الحمدللہ، یا ربی) is chat. `/add name` still means 1. Standalone "یا محیی" stays 1
  (owner-specified in 1.1.6).
- One Surah word for several names: "سورہ یس ملک واقعہ", "یس، ملک، واقعہ، رحمن".
- Comma before a count splits items ("درود پاک 100، 7 آیت الکرسی"); "درود پاک، 100" and 1,000 / ۱،۲۵،۰۰۰ are unaffected.
- Count after a unit ends an item when a new name follows ("درود پاک 100 مرتبہ آیت الکرسی 7 مرتبہ") — this is what
  speech-to-text produces. Count-first reports ("11 بار سورہ اخلاص") are unaffected.
- Count before a Qul set ("3 بار چاروں قل"), Roman "charon/teeno qul".
- "تمام / سب / ساری سورتیں [N بار]", "all surahs" → Surah 1–114. "سب سورتیں پڑھ لیں" (a request) is not counted.
  "پوری لسٹ / full list" asks what is meant.
- Para: "پارہ نمبر 12 پڑھا", ordinal words (تیسواں پارہ), "پارہ عم", "30th para". "ختم قرآن", "قرآن پاک مکمل" = 1.
- Formatting: emoji, *bold*, ~strike~, x100 at the start, praise words around a report ("الحمدللہ درود پاک 500
  مکمل"), "میں نے آج …" and "آج …" sentence orders, completion words (مکمل، complete, done).
- Arabic-keyboard ه / ۂ are folded to ہ ("سوره فاتحه", and the common "لا حول ولا قوۃ الا باللہ" now matches).
- English sun-letter spellings: Ar-Rahman, At-Tin, As-Sajdah, Ash-Shams, An-Nas.
- New aliases: Kausar/Kosar, Muzammil, Takasur, Quraish, Kahaf, Waqia, تبارک (Mulk), یسین / یس شریف / Yaseen Shareef,
  Ayat al kursi / Aayat ul kursi, Darood sharif / Durood shareef / Dorood, کلمہ طیبہ / Kalma Tayyaba (1st), کلمہ شہادت
  (2nd), کلمہ تمجید (3rd), کلمہ توحید (4th).
- Image captions are read as text reports (a counter screenshot captioned "درود 500").
- Plain chat with no number, no catalog name and no reading word is ignored without an OpenAI call. A message that is
  only a number is ignored. Reason-specific replies: missing count, copied full list, whole list, minus sign.
- "/ total" (space after the slash) works. README now says /template is admin-only (as the code always did).

## Voice notes

- Chat gets no reply: a note is only treated as a possible report if it names something from the list (or a
  Surah/Qul/para word), or says a number with a reading word, or is a short "name + number". Otherwise: no AI calls,
  no reply.
- A question mark from speech-to-text no longer blocks a report. A real question ("کیا … پڑھی؟", "کتنا…؟") is chat.
- Notes over 3 minutes, and download/transcription errors, are skipped silently (logged). Before, both replied.
- Number words that speech-to-text produces: سوبار، پانچسو (joined), ہنڈرڈ، ون، ٹائمز (English in Urdu letters), plus
  every fraction above.
- The second transcription pass gets the group's vocabulary and number-word spellings. The first pass stays
  prompt-neutral and both still have to agree on the count.

## Behaviour changes to know about

1. Replies are short receipts by default. Set `REPLY_MODE=full` to keep the full list after every report.
2. A zikr reported without a count now asks for the count instead of adding 1.
3. A well-known Surah name on its own now counts as 1 (ملک alone included).
4. Reports sent between /reset and /reset CODE are archived with the closing week instead of cancelling the reset.
5. Voice notes over 3 minutes and failed transcriptions no longer get a reply.

## Still open — decisions for the group

- Is **درود ابراہیمی** the same as درود پاک, or its own item? (Today: the AI decides; likely a new item.)
- Does **الحمد شریف** mean Surah Fatiha? (Common in Pakistan; not mapped, because it could also be read as the الحمدللہ zikr.)
- **تسبیح فاطمہ**: one item, or 33/33/34 across سبحان اللہ / الحمدللہ / اللہ اکبر?
- **یا رب** and **اللہ اللہ**: same as یا ربی / اللہ, or separate?

## Not fixed in code

- M5 reports on behalf of family ("امی جان درود 1000") are still credited to the sender in /members.
- M7 a voice note still holds the queue while it is transcribed (2 calls + AI); splitting voice onto its own worker
  would change ordering guarantees and needs a design decision.
- Voice accuracy cannot be proven without real recordings. Recommended: collect 30–50 real voice reports (with
  members' consent) and replay them on each release.
