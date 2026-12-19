# Deploying 1.1.13 (do not run until approved)

Order matters: database first (automatic), then config, then the new code.

1. **Back up** the Railway Postgres (Railway → Postgres → Backups → create) and keep `AUTH_ENCRYPTION_KEY` safe.
2. **Move to a Dockerfile deploy.** Push this branch to a private GitHub repo and connect the `dastak-worker` service to
   it (Settings → Source). Railway will use the included `Dockerfile` and `railway.toml` (ffmpeg and npm packages are
   baked into the image, no apt/npm at boot, 10 restart retries). Then remove the start-command override and the
   `DASTAK_SOURCE_00…05` and `DASTAK_SOURCE_SHA256` variables.
3. **Remove leftovers:** `DASTAK_DIAG_AUDIO`, `DASTAK_DIAG_AUDIO_A`, `DASTAK_DIAG_AUDIO_B`, `DASTAK_DIAG_ID`,
   `DASTAK_DIAG_EXPIRES` (may contain a member's voice recording), `PAIRING_PAGE_TOKEN`, `PAIRING_PAGE_EXPIRES_AT`,
   `DASTAK_RELINK_ONCE`, `BASIC_TEST_MODE`. Delete the public domain `dastak-worker-production.up.railway.app`
   (Settings → Networking); the worker needs no inbound traffic once paired.
4. **Optional:** `REPLY_MODE=full` if the group wants the whole list after every report (default is receipts).
5. Deploy. The schema changes run at start-up and only add things: a column `dastak_inbox.attempts` and a table
   `dastak_inbox_dead`. Existing counts, events and the WhatsApp session are untouched.
6. In the group: `/total`, then a test report like `درود پاک ڈیڑھ ہزار` from an admin, check the receipt, and `/undo` it.

Rollback: redeploy 1.1.12. The new column and table are ignored by the old code.
