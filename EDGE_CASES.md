# Dastak AI v1.1.5 — edge-case acceptance checklist
v1.1.5 local candidate; v1.1.4 still deployed. Local candidate only. Deploy only after the owner confirms they have paused testing.
The entire original Urdu list stays in its original layout; no AI arithmetic or label generation is used for fixed items.

## Names, quantities and reporting intent
| Input / situation | Expected behavior |
|---|---|
| darood 100 / 100 Darood Shareef / درود پاک ۱۰۰ | Add 100 to Durood Pak |
| Sorah Fatiha / سورہ فاتحہ | Add one to #1 |
| Inam 22 / Sorah anam 50 | Add 22 / 50 to #6, Al-Anam |
| surah baqra / surah baqara | Add one to #2 |
| Surah yusuf | Add one to #12 |
| تلبیہ 11 / 11 تلبیہ | Add 11 Talbiyah |
| تلبیہ گیارہ دفعہ / talbia gyarah dafa | Add 11 Talbiyah |
| سورہ فاتحہ چار بار | Add 4, not 1 |
| سورہ فاتحہ سو دفعہ | Add 100 |
| درود پاک دو ہزار تین سو | Add 2300 |
| درود پاک ڈھائی سو | Add 250 |
| darood 1.5k / 2 lakh | Add 1,500 / 200,000 |
| Comma-grouped 1,23,456 or 123,456 | Add 123456 |
| WhatsApp bold, check marks, x100 | Clean common formatting; add reported amount |
| Name not in aliases | AI gets the complete catalog and ranked advisory candidates; do not blindly match fuzzy result |
| Ambiguous two similar names | Ask for clarification rather than guessing |
| Existing compound zikr (e.g. سبحان اللہ وبحمدہ) | Match compound entry; do not additionally count سبحان اللہ |
| درود تاج vs درود پاک | Keep separate entries |
| astaghfar 100 (not originally on list) | Add a legitimate new zikr named استغفار if AI/validation recognizes it |
| Later matching variant of dynamic zikr | Reuse the existing dynamic entry |
| A new zikr next week | Keep its label; reset its count |
| Several clear reports in one message | Apply all validated quantities and send one full list |
| Same zikr repeated in a multi-line report | Add its separate quantities together |
| surah baqra sa la kr surah yaseen tk 1 bar | Add 1 to every #2–#36, inclusive |
| surah 2 to 36 2 bar | Add 2 to each #2–#36 |
| چاروں قل | Add one each to #109, #112, #113, #114 |
| تین قل / three quls 2 | Add to #112–#114 |
| 5 para / پارہ=5 | Add five completed paras |
| پارہ نمبر 5 | Add one completed para |
| para 5 | Ambiguous: request clarification |
| Quran completed report | Separate Quran counter; no inferred additional Surah entries |
| 0, negative, fractional counts (without a valid magnitude), malformed comma grouping, reversed range | Clarify; no addition |
| Invalid or huge count overflow | No contribution; clear failure message |
| Greeting, blessing, ordinary discussion, question, future plan | Ignore unless clear recitation report; ambiguous report may request clarification |
| A pasted full total list or forwarded report | Ignore to avoid duplication; forwarded report only added if explicitly resubmitted with /add |
| Partial numbered cumulative list | Clarify; never silently interpret as new deltas |
| One numeric quantity but AI proposes another | Reject; no automatic count |

## Voice messages
| Input / situation | Expected behavior |
|---|---|
| Urdu voice report تلبیہ گیارہ دفعہ | Urdu-preferred primary plus automatic-language alternate transcriptions; require both extracted quantities to agree on 11 |
| Urdu mixed with English and Roman Urdu quantities | Normalize based on the transcript; require explicit quantity evidence |
| Missing or disputed voice quantity, same independently identified name | Show the understood name; accept a number only from same sender within five minutes, as the next message |
| Ambiguous name | Ask for full name and count, not just number |
| Alternative ASR spellings of one specific new verse | Joint AI name resolution with source spans from both transcripts; shared explicitly evidenced count only |
| إن ربي على كل شيء حفيظ سو دفعہ پڑھا ہے | Create/reuse exact user-confirmed new zikr and add 100 if transcripts agree |
| Another reader sends 100 while first reader has a pending voice | Ignore the unrelated number unless that reader has their own valid pending voice |
| Number repeats after successful confirmation | Do not add again |
| Delete original voice or numeric answer, after confirmation | Revoke the same linked contribution once |
| Edit numeric confirmation | Replace original voice contribution, not add a second report |
| Ordinary voice chat or forwarded audio | No addition; forwarding ignored |
| Long voice note >3 minutes / 10 MB | Request shorter note or written report |
| Audio download/transcription/AI failure | No addition; ask for written report |
| Both models mishear the same number | Still a possible error; use /check and correction |
| API rate limit, temporarily unavailable | Retry once; then clarify rather than adding a guessed count |

## Edit, delete and concurrency
| Situation | Expected behavior |
|---|---|
| A sends Fatiha 100, B sends Fatiha 5 | Total increases by 105 |
| A edits the original message from 100 to 10 | Total becomes prior baseline +15, not +115 |
| A edits again to 20 | Baseline +25 |
| A changes report from Fatiha 20 to Baqarah 3 | Fatiha retains B's 5; Baqarah +3 |
| A changes a multi-item report | Remove only A's prior contribution and apply the corrected report atomically |
| A edits to the same amount | No additional increment |
| A edits same one-item report to 0 | Cancel that contribution |
| A edits to unclear text | Keep last valid contribution and request clarification |
| A edits a /add report | Replace contribution using same report parser |
| A edits a message into /reset or /set | Never execute administrative commands from edits |
| A deletes report for everyone | Reverse its latest recorded contribution, not the original number |
| A deletes after editing 100 to 10 | Subtract 10, leave B's 5 |
| Delete for me / local chat cleanup | No effect on group count |
| Delete before original reaches worker | Sender-bound tombstone prevents late report from being counted |
| Double notification for same deletion | No repeated subtraction |
| An edit arrives after revoke | No addition; deletion is terminal |
| Member tries to edit or revoke another reader's record | No change; admin can reconcile with /check and /set |
| Admin previously corrected affected total | Block automatic historical subtraction if conflict detected |
| Delete/modify message from last week | No change to current or archived counts |
| Two distinct identical reports | Both add; text equality is not a deduplication key |
| Same message ID redelivered | Count once |
| 100 distinct messages + 20 redeliveries | Simulated burst totals 1100 for Talbiyah 11 each |
| Database transaction interruption | Rollback; pending encrypted inbox item remains for retry |
| Worker crashes after commit, before inbox deletion | Redelivery checks event identity, does not increment again |
| Worker crashes after WhatsApp accepted reply, before sending was recorded | Possible duplicate list response, not duplicate count |
| WhatsApp cannot deliver event at all | Cannot reconstruct from an event never received; reconcile before reset |
| Simultaneous or rapid reports while AI/voice is busy | Persist first, process in FIFO order; full list after each successful transaction |
| Very slow transcription/AI API | Later reports can wait in queue; no guarantee of immediate latency |
| Process unavailable before message is durably received | Reconnect may recover recent reports; missed notifications remain possible |

## Admin, weekly archive, security
| Situation | Expected behavior |
|---|---|
| Ordinary user /set, /seed, /check, /undo, /reset | Deny administrative mutation or audit |
| Administrator replies /check to original report | Show exact stored contribution/status |
| Administrator /set | Absolute count, not a delta |
| Administrator /undo | Allowed only if affected records have not subsequently changed |
| Admin /reset | Confirmation code required |
| Different admin confirms code | Reject |
| Reports arrive between reset request and confirmation | Invalidate confirmation; request fresh code |
| Reset confirmed and pending report logically arrives after it | New week, with confirmation-based boundary |
| Earlier offline report reappears after reset | Do not add to new week |
| Reset after Nashist | Archive full old totals and retain custom labels; clear new week |
| Admin /last | Previous full totals (available to group members) |
| Original seed already applied | Do not overwrite using a second seed |
| Message from other group / direct chat / bot itself | Ignore |
| Unlinked WhatsApp account | Stop problematic session retry; manually relink |
| Privacy | Process configured group only; encrypted pending inbox; no raw downloaded audio retained by app |

## Verification status
This checklist includes expected behavior, not a claim of full real-world validation. The local automated suite tests core parsing, correction math, WhatsApp event payloads, mock AI/transcription, encryption, and simulated message bursts. Four PostgreSQL integration tests need a separate disposable database. Test real WhatsApp edit and deletion events, simultaneous readers, and Urdu voice reports in the Dastak test group after owner approval. Do not deploy to the live worker during testing without the owner's consent.
