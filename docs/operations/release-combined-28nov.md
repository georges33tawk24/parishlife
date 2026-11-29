# Release: combined-28nov to parish-life.org

Prepared 29 November 2026. **Deployed 29 November 2026, 02:32–02:36 UTC, as `f2e4e5f`** (the tested head: `c3b442b` plus the test speed-up and the rail's "Close all" contrast fix), at the owner's go-ahead, from the owner's own `az login`. Healthy, smoke 3/3; details in the deployment log of [frontend-hosting.md](frontend-hosting.md).
The general steps live in [deployment-and-rollback.md](deployment-and-rollback.md); this page is only what is particular to this release.

| | |
|---|---|
| Live before | `ae3ff34` (Colin's base); rollback package `artifacts/api-ae3ff34.zip` |
| This release | branch `combined-28nov`, commit `f2e4e5f` (49 commits over `ae3ff34`) |
| Package | `artifacts/api-f2e4e5f.zip`, built by `pwsh tools/Publish-ParishLife.ps1` |

## What changes for people

Owner lists 1 and 2 of 27–28 November: sign-in and sign-up in the A3 design; god mode for super admins; Administration in tabs with
Registration; Requests counts and folded queues; sacraments for several people and both spouses; People (unlink, photos, delete,
phone codes); calendar (compact month, day panel, parishioners see confirmed events); groups, volunteers (new places), services;
inbox as one chat per person with read ticks, voice notes and voice/video calls; fewer "not connected" notices; crowded screens fixed;
a parish opens at once (the opened page first, the rest in the background).

## Before the deploy

1. **Stored data:** additive only (`ConversationMember.SeenAt`, `InboxMessage.Voice`, new `PersonPhoto` and `InboxVoice` records).
   No index change in `docs/cosmos/containers.json`, so no `Initialize-Cosmos.ps1` step. The previous version ignores the new fields,
   so a rollback needs no database step.
2. **Settings:** nothing new is required. Optional `Calls__RelayEndpoint` = the Azure Communication Services endpoint, for the TURN
   relay (calls between two strict networks). Empty = STUN only, as today; the managed identity needs a role on that resource first.
   Without Azure: `Calls__TurnUrls__0` (for example `turns:turn.example.org:5349`) with `Calls__TurnSecret` (Key Vault reference) for
   a self-hosted coturn server. Both or neither: the API refuses to start with only one.
3. **Encryption:** calls are end-to-end encrypted by WebRTC. Voice notes are now encrypted by the API with its key ring before they
   are stored, so a voice note restored into another environment (another key ring) cannot be played there.
4. **Headers:** `Permissions-Policy` now allows `camera=(self)` and `microphone=(self)` (voice notes and calls, this origin only).
5. **Single instance:** live messages and call signalling (`GET api/me/live`, server-sent events, 25-second keep-alive) are held in
   memory, so the app must stay at one instance. Scaling out needs a shared backplane first.
6. Check the startup setting groups (Turnstile, Email, ExternalSignIn, and Calls if TURN is used) as in the runbook.

## Deploy (owner's terminal, after `az login`)

```bash
az webapp deploy -g rg-parishlife -n app-parishlife --src-path artifacts/api-f2e4e5f.zip --type zip --clean true
```

## After the deploy

1. `https://parish-life.org/health/ready` answers Healthy.
2. Smoke test from a clean checkout of `f2e4e5f`:
   `cd frontend && npm ci && SMOKE_URL=https://parish-life.org npx playwright test e2e/smoke.spec.mjs --reporter=list`
3. By hand: sign in, open a parish (the page shows at once, a thin bar runs while the rest loads), send an inbox message, record a
   voice note, and try a call between two people.
4. Application Insights: no new failures for the release.

## Rollback

Deploy the `ae3ff34` package again (keep it, or rebuild it from that commit with `Publish-ParishLife.ps1`):

```bash
az webapp deploy -g rg-parishlife -n app-parishlife --src-path artifacts/api-ae3ff34.zip --type zip --clean true
```
