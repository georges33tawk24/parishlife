# Hosting the frontend with the API (single origin)

**Owner decision (17 November 2026):** the API on App Service `app-parishlife` serves the frontend from its own origin (option 1 of the three discussed). The alternatives were separate static hosting behind Front Door, or not hosting the pages yet.

The API's cookies (`__Host-ParishLife`, `__Host-ParishLife.Csrf`) are `Secure` and `SameSite=Strict`, and the API has no CORS. So the pages and `/api` must come from the same HTTPS origin.

## How it works

- **Package:**
  - `tools/Publish-ParishLife.ps1` runs `npm ci` and `npm run build`, then `dotnet publish -p:IncludeFrontend=true`, which copies `frontend/dist` into `wwwroot`.
  - It checks the package: no tests, AppHost, tools, end-to-end host or key files.
  - It zips the package with the Windows `tar.exe`, which writes forward-slash paths.
  - It prints the deploy command and makes no Azure calls.
  - `-IncludeFrontend:$false` builds the old API-only package.
- **Serving:** `UseParishLifeFrontend` (`ParishLife.Api/Extensions/FrontendHostingExtensions.cs`) serves `wwwroot` only when `wwwroot/index.html` exists, so an API-only package behaves exactly as before. It sits before the rate limiter, so loading pages and assets does not use up a client's API budget.
- **Compression (24 November 2026):**
  - `npm run build` ends with `scripts/precompress.mjs`, which writes a Brotli (quality 11) and a gzip (level 9) copy next to every built script, style sheet and SVG under `dist/assets`. On a slow line this is a third fewer bytes than compressing on the fly: the public script is 124 KB instead of 185 KB.
  - `Middleware/PrecompressedAssets.cs` sends the `.br` or `.gz` copy when the browser accepts it, with the original type, `Content-Encoding` and `Vary: Accept-Encoding`. Other responses outside `/api` are still compressed on the fly; `/api` is never compressed.
- **First paint:** `index.html` and `landing.html` carry a tiny inline loader inside `#root`, which React replaces on its first render, so a slow line shows the name at once instead of a blank page. `public.html` has its own candle loader, whose safety fade-out was moved from 8 s to 30 s so it no longer disappears before the page arrives.
- **Caching:**
  - Hashed build files under `/assets/app/` are cached for a year (`immutable`).
  - Pages, `sw.js` and the manifest are revalidated on every visit (`no-cache`).
  - `/api` stays `no-store`.
- **Content-Security-Policy (pages only):**
  - Scripts come only from this origin, from Cloudflare Turnstile (`challenges.cloudflare.com`), and from the exact inline start-up script of each page. Those scripts are allowed by SHA-256 hashes computed from the published HTML when the API starts, so editing them needs no policy change.
  - Styles come from this origin and Google Fonts. Inline styles are allowed, which the print views need.
  - Fonts come from `fonts.gstatic.com`.
  - Images: this origin, `data:`, `blob:`, and any HTTPS address (parish photos).
  - Connections: this origin and Turnstile only.
  - Frames: Turnstile only.
  - No plugins. The pages may not be framed (`frame-ancestors 'none'`). `base-uri` is limited to this origin.
  - `form-action` allows this origin plus the external sign-in providers' authorization origins (`https://accounts.google.com`, `https://login.microsoftonline.com`) and `https://login.live.com`, which Microsoft uses for personal accounts. Google/Microsoft sign-in is a same-origin form post that the API answers with a redirect to the provider. Browsers apply `form-action` to that redirect too, so with `'self'` alone Chrome silently blocked it (found live on 20 November 2026). A new provider (for example Apple) needs its authorization origin here, and that follows from `ExternalProviderOptions.Providers`.
  - If a new external service is added (maps, embedded video…), add its origin in `ContentSecurityPolicy`; the browser tests fail on any blocked resource.
- **Unchanged:** routing, authentication, CSRF and the security headers. `/api/*` and `/health/*` behave as before.

## Verification (17 November 2026)

- **Publish:** the API files are identical with and without the frontend. The frontend adds the 74 files of `frontend/dist` under `wwwroot`. `Publish-ParishLife.ps1` produced a 147-file zip with no backslash entries.
- **Local run:** the published `ParishLife.Api.dll`, run in Development with local storage, answered:
  - `/`, `/index.html` and `/public.html`: 200 (`no-cache`)
  - a hashed asset: 200 (`immutable`)
  - `/api/auth/csrf`: 200 (`no-store`)
  - `/health/live`: 200
- **`FrontendHostingTests`:** pages are served with caching and the hashed policy, assets and `/api` carry no page policy, and without a web root no pages are served.
- **Browser tests:** the end-to-end host now serves the pages through this same code (web root = `frontend/dist`). `npm run e2e` passes 9/9 with the policy enforced, with no blocked resource in any screen for any role, in English or Arabic.
- **Not exercised:** Turnstile, which is not configured locally, and the deployed App Service.

## Deploying (each deployment still needs the owner's go-ahead)

1. From a clean checkout of the commit to deploy, run `powershell -File tools/Publish-ParishLife.ps1` (it needs .NET SDK 10.0.4xx and Node).
2. In the Azure session, after `az login`, run the command it prints: `az webapp deploy -g rg-parishlife -n app-parishlife --src-path <zip> --type zip --track-status false`. It returns once the package is stored; then wait for `/health/ready` (about two and a half minutes).
3. Check:
   - `https://<host>/` shows the public home page and `/index.html` the sign-in page (since `0d35ee3`).
   - `/health/ready` reports Healthy.
   - A sign-in completes in the browser.
   - In Application Insights, no CSP or `/api` errors.

**Runs from the package (since 30 November 2026, owner's go-ahead "Yes, set it up"):** `WEBSITE_RUN_FROM_PACKAGE=1`. A deploy stores the zip in `/home/data/SitePackages`, names it in `packagename.txt` and restarts the app, which mounts it read-only as `/home/site/wwwroot`; nothing is unpacked over the running files, so the half-replaced assemblies (`BadImageFormatException`) and the minutes-long unpacking are gone (the server's own deploy step takes about 4 s). Production writes nothing to its folder (records in Cosmos, files and the key ring in Blob); the data snapshot command writes only to the folder it is given. Old packages stay in `SitePackages`; delete those no longer needed for rollback. Rollback: deploy the previous zip the same way. To turn it off: delete the setting, deploy with `--clean true` (the files under `/home/site/wwwroot` are from the last unpacked deploy, `4c13dd0`).

**A deploy no longer takes the site down** (`7a4ed0e`, 1 December 2026 00:59–01:03 Beirut): Azure starts the new container beside the old one and moves traffic only when the new one passes its startup probe; 307 health checks every 2 s, none failed. The outages of 30 November came from unpacking into the live folder (before the switch), from switching the setting on (a start under way was cut short, "Container failed to remount volume"), and from a start that passed Azure's 230-second limit (22:09:15: the container was killed and the site restarted, down 22:09:52–22:11:34). **A restart outside a deploy** (platform maintenance, a crash, a settings change) still leaves the site down for the whole start, because there is no second container. **Where a start spends its time** (every start logs `Startup: process began …; Main after … s; listening after … s`, Program.cs; set it against the container log `/home/LogFiles/*_docker.log`): for `7a4ed0e`, container running 23:01:10 → .NET process 23:02:08 (58 s: the platform's container start-up, before any of our code) → Main 1.7 s later → listening 41.5 s later (about 28 s untraced, before telemetry runs; then 13 s for Cosmos and the data-protection key ring, 6.5 s of it the first managed-identity token) → probe passed 23:02:52 (101.6 s in all). Other starts that evening took 57–230 s. The same package listens in 1.2 s locally with local storage, so the app's 41 s are its Azure start-up (SDKs, telemetry, key ring) on one B1 core. Options, each needing the owner: a longer `WEBSITES_CONTAINER_START_TIME_LIMIT` (no more kill-and-retry on a slow start), ReadyToRun (if the untraced 28 s is compilation), a larger plan, or a Standard-tier slot.

Before each deploy, preview the Cosmos index with `tools/Initialize-Cosmos.ps1` (without `-Apply`) and apply only if it plans a change. The queries filter on the paths in `docs/cosmos/containers.json`, and the local store refuses queries on unindexed paths to catch a missing one.

## Deployment log

- **18 November 2026, `a156ae3`** (Azure session, owner's go-ahead):
  - Packaged with `Publish-ParishLife.ps1 -OutputRoot …`: 145 files, no backslash entries.
  - Deployed to `app-parishlife` at 14:54 UTC.
  - Cosmos index already matched the manifest, so nothing was applied.
  - `/health/ready` Healthy. `/` and `/public.html` carry the policy, and hashed assets are `immutable`. `/api` unchanged.
  - The existing Key Vault-wrapped key ring was reused.
  - Owner browser sign-in (password and authenticator) at 15:08 UTC. Application Insights afterwards showed no exceptions, failed dependencies or error traces. The only 404s were `api/public/homepage` and `api/public/app/manifest`: nothing is published yet, and the pages fall back as designed.
  - Afterwards the script was fixed to work without `-OutputRoot` under Windows PowerShell 5.1.
- **18 November 2026, `094f9d5`** (Azure session, owner's go-ahead):
  - Packaged with `Publish-ParishLife.ps1` without `-OutputRoot`: 145 files, no backslash entries. Only `ParishLife.Api.dll`/`.pdb` differ from the `a156ae3` package.
  - Cosmos index matched the manifest, so nothing was applied.
  - Deployed 15:52–15:54 UTC; the app started at 15:53:51.
  - `/health/ready` Healthy. Pages carry the policy, and hashed assets are `immutable`. `/api` unchanged.
  - The existing key ring was reused (unwrapped with key version `426eb917…`, no new key).
  - **Sign-in limit (option A) confirmed live:** 30 rapid `auth/csrf` calls returned 200 and 30 rapid `auth/me` calls returned 401, with no 429s. There were no 429s at all after the deploy.
  - Owner visit at 15:56 UTC: `auth/me`, `me/parishes` and `me/capacities` returned 200. No exceptions besides the start-up cancel, no failed dependencies, no error traces.
  - **Known issue found:** "Sign out" in the portal's user menu froze the tab and never sent `auth/logout`. In `Portal.jsx` the shell's own `signOut` handler shadowed the imported API `signOut` and called itself forever. The same bug was in `a156ae3`. Fixed in the next commit, which adds browser tests that sign out and check the session is gone.
- **18 November 2026, `63aa347`** (Azure session, owner's go-ahead):
  - Packaged with `Publish-ParishLife.ps1` without `-OutputRoot`: 145 files, no backslash entries.
  - Compared with the `094f9d5` package, 10 files differ, all explained:
    - the three rebuilt chunks (`portal-*`, `api-data-*`, `public-*`) and `index.html`/`public.html`, which point to them. The old bundle had dropped the API sign-out function entirely because nothing called it; the new portal chunk imports it, and the other two chunks change only by the minifier's renamed short identifiers.
    - `ParishLife.Api.dll`/`.pdb`: no backend source changed. The DLL embeds its build commit (`1.0.0+<commit>`), so a few hundred bytes differ at the same file size.
  - Cosmos index matched the manifest, so nothing was applied.
  - Deployed 16:20–16:22 UTC; the app started at 16:21:53.
  - `/health/ready` Healthy. `/` and `/public.html` carry the policy, and the new `portal-w_ZLSzE2.js` is served `immutable`. `/api` unchanged.
  - The existing key ring was reused (unwrapped with key version `426eb917…`, no new key).
  - **Sign-out confirmed live:**
    - 16:23 UTC: the owner signed out (`auth/logout` 204), then signed back in (`login` 202, `login/mfa` 200).
    - 20:25–20:26 UTC re-test: sign-in, then a reload while signed in (`auth/me` 200), then sign-out (`auth/logout` 204), then a reload, which stayed signed out (`auth/me` 401).
  - Application Insights after both visits: no 429s, no exceptions besides the start-up cancel, no failed dependencies, no error traces. The only other error-range response was App Service's start-up `robots933456.txt` probe (400).
- **18 November 2026, `b451301`** (Azure session, owner's go-ahead):
  - Packaged with `Publish-ParishLife.ps1`: 145 files, no backslash entries.
  - Compared with the `63aa347` package, 6 files differ, all explained:
    - `appsettings.json`: the new `AllowedHosts` value.
    - The rebuilt portal chunk `portal-CBbgmEAd.js`, which replaces `portal-w_ZLSzE2.js` (sign-in check guards), and `index.html`, which points to it.
    - `ParishLife.Api.dll`/`.pdb`: the guest request form is now `[TurnstileProtected]`.
  - Cosmos index matched the manifest, so nothing was applied.
  - Deployed 22:13:27–22:13:34 UTC; serving again at 22:14:36.
  - `/health/ready` Healthy. Pages carry the policy, and the new portal chunk is served `immutable`.
  - The existing key ring was reused (key version `426eb917…`).
  - Turnstile was still off, because no keys were set yet. Sign-in behaved as before.
  - Owner visit on `parish-life.org` at 22:17–22:18 UTC: `login` 202, `login/mfa` 200, `auth/me` 200, `logout` 204, then `auth/me` 401.
- **20 November 2026, `ea2e388`** (Azure session, owner's go-ahead): Google/Microsoft sign-up code plus the draft privacy and terms pages.
  - 147 files: the live 145 plus `privacy.html` and `terms.html`. Changed: the API dll/pdb, the portal and public chunks, and `index.html`/`public.html`. No index change.
  - Deployed 12:01:28–12:03:26 UTC. Healthy, all pages carry the policy (`/privacy.html`, `/terms.html` and `?lang=ar` 200, with the draft banner), and the new portal chunk is served `immutable`.
  - The key ring was reused (unwrap with `426eb917…`).
- **20 November 2026, `ea2e388` plus the `form-action` fix** (Azure session, owner's go-ahead):
  - **Bug found live:** with Google switched on, "Sign up with Google" did nothing on one click. The page policy's `form-action 'self'` made Chrome block the API's redirect to `accounts.google.com`. A second click re-sent the spent Turnstile token, and the 400 `turnstile_failed` JSON replaced the page. The logs showed each first POST answered 302, with no Google callback.
  - **Fix:** `form-action` now also lists the providers' authorization origins (see "How it works"), with a test in `FrontendHostingTests`. 547 backend tests pass (64 unit / 483 integration).
  - The package differs from `ea2e388` only in `ParishLife.Api.dll`/`.pdb`. It was built from the `ea2e388` checkout with this fix, before the fix had a commit of its own.
  - Deployed 17:31:59–17:33:59 UTC. Healthy, and the live `form-action` is `'self' https://accounts.google.com https://login.live.com https://login.microsoftonline.com`.
- **21 November 2026, `39e5df6`** (Azure session, owner's go-ahead): one press per provider sign-in, account email through Resend, final privacy and terms.
  - 147 files. Compared with the live `ea2e388` plus the fix, only these differ: the API dll/pdb, the portal chunk (`portal-C1oHGJX7.js`), `index.html`, `privacy.html` and `terms.html`. No index change. The `form-action` fix is included.
  - The first attempt (15:14 UTC) failed before upload, on a local DNS failure resolving the scm host, so nothing changed. The retry deployed at 15:15:41–15:17:35 UTC.
  - Healthy, and the key ring was reused (unwrap with `426eb917…`). Every page carries the policy.
  - The privacy and terms pages (also `?lang=ar`) have no draft banner and no placeholders.
  - A failed check on a portal form post now answers 302 to `/index.html?external=check-failed` instead of JSON.
  - The privacy text's 90-day log retention is true: Application Insights' `App*` tables keep 90 days, and App Service file and HTTP logging are off.
  - The Microsoft app registration got its home page (`/public.html`), terms and privacy URLs via Graph.
  - Resend was then switched on (see `docs/operations/notification-delivery.md`, "Email: live setup").

- **29 November 2026, `f2e4e5f`** (this Mac's session, owner's go-ahead "Yes, deploy", owner's own `az login` with MFA): combined-28nov, the owner's lists of 27–28 November, calls and voice notes, progressive loading. Replaces Colin's `ae3ff34`.
  - Packaged with `Publish-ParishLife.ps1`: 399 files, `artifacts/api-f2e4e5f.zip`. Rollback package built from `ae3ff34` beside it: `artifacts/api-ae3ff34.zip` (397 files).
  - Before: setting groups complete (Turnstile, Email, Google, Microsoft with managed identity, WebPush), no `Calls__*` (STUN only), plan B1 with 1 instance (the live channel needs one), `/health/ready` 200.
  - No Cosmos index change in this release, so nothing was applied.
  - Deployed 02:32:50–02:36:37 UTC: `RuntimeSuccessful`, 1 of 1 instances.
  - `/health/ready` Healthy; `Permissions-Policy` now allows `camera=(self)` and `microphone=(self)`; the served portal chunk `portal-BKiXo0WS.js` matches the build. Production smoke 3/3 (11 s).
  - Not checked: Application Insights after the deploy (CLI extension not installed), and a signed-in visit, a two-person call and a voice note by hand.

- **29 November 2026, `e1e0966`** (this Mac's session, owner's go-ahead "push and deploy"): name suggestions English↔Arabic, WhatsApp-style voice notes, full-page inbox, dropdowns that stay open while the page glides, a failed save that says so at once.
  - Packaged with `Publish-ParishLife.ps1`: 402 files, `artifacts/api-e1e0966.zip`. Before it: the full browser suite on that build, 55 passed in 3 parts (a first run on `3c4be28` found the dropdown and save-message bugs, fixed in `e1e0966`).
  - No Cosmos index or setting change. Deployed 11:08:36–11:11:06 UTC: `RuntimeSuccessful`, 1 of 1 instances.
  - `/health/ready` Healthy; served portal chunk `portal-DABFcPZl.js` matches the build; production smoke 3/3. Rollback: `artifacts/api-f2e4e5f.zip` (the previous release) or `artifacts/api-ae3ff34.zip`.

- **29 November 2026, `2185214`** (this Mac's session, owner's go-ahead "Push and deploy"): one style line over `e1e0966`, disabled dropdowns show one arrow in dark mode (District before a governorate). Checked by screenshots (dark English and Arabic, light); the full browser suite was not rerun for this one-line change.
  - 402 files, `artifacts/api-2185214.zip`. Deployed 11:16:29–11:19:13 UTC: `RuntimeSuccessful`, 1 of 1 instances. Healthy; the served `portal-CuitbKgO.css` carries the new rule; production smoke 3/3. Rollback: `artifacts/api-e1e0966.zip`.

- **29 November 2026, `b1543a9` and the Cloudflare TURN relay switched on** (this Mac's session, owner's go-ahead "Deploy and switch on", after a live call failed between two strict networks):
  - Deployed 11:43:47–11:46:12 UTC: `RuntimeSuccessful`, 1 of 1 instances; Healthy; production smoke 3/3; `GET api/calls/settings` still 401 signed out.
  - The owner created the TURN key in Cloudflare and saved its API token in `keyvault-parishlife` as `cloudflare-turn-token` himself (after giving his own account Key Vault Secrets Officer on that vault). He also granted `id-parishlife` Key Vault Secrets User on that one secret, like the other four.
  - App settings (11:46:42 UTC): `Calls__CloudflareTurnKeyId` (the key's ID, not secret) and `Calls__CloudflareTurnToken` = `@Microsoft.KeyVault(SecretUri=https://keyvault-parishlife.vault.azure.net/secrets/cloudflare-turn-token)`. The reference read AccessToKeyVaultDenied until the grant, then Resolved at 12:04:37 after a reference refresh; app restarted 12:04:48; Healthy and smoke 3/3 again.
  - Not checked here: a real call through the relay (needs two signed-in people on strict networks). Rollback of the relay alone: remove the two `Calls__Cloudflare*` settings.

- **29 November 2026, `7351098`** (this Mac's session, owner's go-ahead "Push and deploy"): calls with trickle ICE (ring in about a second, connect at once), a phone-like ring and a system notice for incoming calls, "Too many attempts" reads retried after Retry-After, and a call ringing a closed ParishLife through push.
  - 405 files, `artifacts/api-7351098.zip`. Before it: full browser suite on `6b8e86b` (55, the axe tour rerun with its new 4-minute limit), backend inbox/calls/delivery/sweep, rate-limit and security tests, 122 unit tests; two-browser call timings and a tab reopened mid-ring. The full browser suite was not rerun for `7351098` (calls only).
  - Deployed 13:00:12–13:03:30 UTC: `RuntimeSuccessful`, 1 of 1. Healthy; served `portal-CmF2UBvx.js` matches the build; `sw.js` carries the call notices; `POST api/calls/{id}/candidates` 401 signed out; `Calls__CloudflareTurnToken` still Resolved; production smoke 3/3. Rollback: `artifacts/api-b1543a9.zip`.
  - Not checked here: a real call between two people on strict networks through the relay, and a phone receiving the ringing push.

- **29 November 2026, `0260ae9`** (this Mac's session, owner's go-ahead "Deploy + turn on HTTP/2"): the inbox read-receipt loop (it froze "Loading messages…" and timed sends out), a faster inbox list, instant sending without popups. Deployed 16:27–16:29 UTC; HTTP/2 turned on for `app-parishlife` (`az webapp config set --http20-enabled true`). Rollback: `artifacts/api-7351098.zip`.

- **29 November 2026, `3c60138`** (this Mac's session, owner's go-ahead "Push and deploy"; pushed to `combined-28nov` first, `0260ae9..3c60138`): Organizations as tables with the setup checklist and simple placement, administration pages in the rail, chat photos/videos/documents and emoji, calls with screen sharing, a minimised call, corners and a camera switch, and editing/deleting never-verified organizations.
  - 405 files, `artifacts/api-3c60138.zip`; nothing from tests, AppHost or the e2e host (only the usual `appsettings.Development.json`, local-storage settings with no secrets, read only in Development). Before it: 122 unit and 598 integration tests; the full browser suite on the previous build (its failures were the setup checklist's 400, fixed, and two test sign-ins that reused an authenticator code), then the failed tests and the new call and attachment tests again, passing.
  - Deployed 17:16:56–17:19:44 UTC: `RuntimeSuccessful`, 1 of 1. Healthy; served `portal-BNiA5ogF.js` matches the build; the new routes answer 401 signed out; production smoke 3/3. **HTTP/2 now negotiated on `parish-life.org`** and on the default host. Application Insights: 16 asset/page 500s within 17:19:30–17:19:31 (`BadImageFormatException`, the file-swap window), then 0 errors in 35 requests. Rollback: `artifacts/api-0260ae9.zip`.
  - Not checked here: a real call with screen sharing between two people, the camera switch on a phone, and an attachment sent on the live site.
- **30 November 2026, `d243537`** (this Mac's session, owner's go-ahead "Test, push, deploy"; pushed to `combined-28nov` first, `eaf16ae..d243537`): the fixes from the live check and the demo seeding (`d6aa664`, `3d7f319`): the right church in Access and billing, the archdiocese shown in Parish settings, staff-only reads skipped for members, one registration-policies read instead of one per event, real service requests, a save reloads only the modules it changed, new records open at once, an ended session shows the sign-in page, and the office adds people to an approved ministry.
  - 405 files, `artifacts/api-d243537.zip`; nothing from tests, AppHost or the e2e host. Before it: 122 unit and 599 integration tests (3 skipped); the full browser suite 56/58, its two failures caused by this Mac's full disk (`ENOSPC`, 500s from local test storage), then both again, passing, after freeing space.
  - Deployed about 07:55–07:58 UTC. Healthy; served `portal-Ds7vYUTP.js` matches the build; the new `calendar/registration-policies` route answers 401 signed out; production smoke 3/3. Application Insights: 8 `GET …/events/{eventId}/registration` 500s at 07:57 (the file-swap window, from a tab still on the old build), then none; from 07:58 one `registration-policies` read replaces the per-event reads. Rollback: `artifacts/api-3c60138.zip`.
- **30 November 2026, `50a12f0`** (owner's go-ahead "Yes, deploy"; pushed to `combined-28nov` first): a tab opened before a deploy reloads once instead of showing "This page could not open" when a removed script file is asked for (`src/lib/stale-build.js`, on Vite's `vite:preloadError`; at most once a minute, never offline); a super admin's Approve on a join request is the final decision (the API's ClergyAuthority lets an operator decide); group dialogs reload only the ministries collections instead of every module.
  - 405 files, `artifacts/api-50a12f0.zip`; nothing from tests, AppHost or the e2e host. Frontend only. Before it: all frontend checks (new `checks/stale-build.mjs`, super admin decision in `checks/ministries.mjs`), format, routes, build; browser tests regressions, ui-states and portal 22/22.
  - Deployed 08:31:06–08:33:33 UTC: `RuntimeSuccessful`. Healthy; served `portal-9UascmIY.js` and `stale-build-CTukTdqe.js` match the build; production smoke 3/3. Application Insights 08:31–08:36: no 5xx, no 429, no missing assets. This was the last deploy that leaves open tabs on the error screen; tabs opened from now on reload by themselves. Rollback: `artifacts/api-d243537.zip`.
- **30 November 2026, `ac9e03b`** (owner's go-ahead "Yes, deploy"; pushed to `combined-28nov` first): a new registration form without consent wording is accepted (the calendar's "Open registration: Yes" created none, I-15/I-16); sign-in takes a username of letters only (an email keeps its digits), with Forgot first and Verify second, smaller; the Send code note says a code goes only to an account waiting for one; Platform accounts show a tick or shield for verified and authenticator; Services & Activities plan details keep their padding; a screen that cannot download its file reloads once too (`0733453`).
  - 405 files, `artifacts/api-ac9e03b.zip`; nothing from tests, AppHost or the e2e host. Before it: 123 unit tests (new `RegistrationDtoValidationTests`), registration integration tests 27/27, all frontend checks, format and build; browser tests account, regressions (two new), portal and ui-states (a first run had two timing failures that passed on rerun, and one wrong assertion of the new test, fixed).
  - Deployed 12:31:30–12:34:04 UTC: `RuntimeSuccessful`. Healthy; served `portal-DJsR2W2C.js` matches the build; production smoke 3/3; Application Insights 12:31–12:35: no 5xx, no 429, no missing assets. Rollback: `artifacts/api-50a12f0.zip`.
- **30 November 2026, `a6ef47a`** (owner's go-ahead "Yes, deploy"; pushed to `combined-28nov` first): a super admin moves a placed church to another archdiocese (`POST /api/parishes/{id}/jurisdiction/move`, password and authenticator code) and deletes an archdiocese, verified or not, once no church, bishop or staff appointment depends on it; Organizations has "Move to another archdiocese" and "Delete archdiocese".
  - 405 files, `artifacts/api-a6ef47a.zip`; nothing from tests, AppHost or the e2e host. Before it: 123 unit and 600 integration tests (3 skipped), frontend checks, routes and build, the new `organizations.spec.mjs` and the operator browser tests.
  - Deployed 13:32:46–13:35:13 UTC: `RuntimeSuccessful`. Healthy; served `portal-CjuhnTiN.js` matches the build; the move route answers 401 signed out; production smoke 3/3; Application Insights 13:32–13:36: no 5xx, no 429, no missing assets. Rollback: `artifacts/api-ac9e03b.zip`.
- **30 November 2026, `4c13dd0`** (owner's go-ahead "deploy it then"; pushed to `combined-28nov` first): gift lines keep their giver and fund after a reload (I-19: the counting session answers each line's fund and giver as GUID fields, with hyphens, while records are named by the bare id); a service-plan item's hymn and assignee likewise.
  - 405 files, `artifacts/api-4c13dd0.zip`; nothing from tests, AppHost or the e2e host. Frontend only. Before it: 123 unit and 600 integration tests (3 skipped), all frontend checks (new assertion in `checks/finance.mjs`), format, routes, build; the whole browser suite 61/61 (Firefox skipped).
  - Deployed 21:56:52–22:02:41 UTC; the client's `az webapp deploy` gave up at 22:01:53 with a 504 from the deployment service (Kudu), but its own log reads "Deployment successful". **The site did not answer from about 21:59 to 22:04** (health timed out; a sign-in at 21:59:45 waited 111 s and was abandoned), then warmed up slowly (a sign-in at 22:07:13 was abandoned after 33 s; the next, at 22:08:11, took 10 s and went through). Longer than the earlier deploys' few seconds of 500s: the case for `WEBSITE_RUN_FROM_PACKAGE` or a staging slot, still waiting for the owner's go-ahead. Afterwards: healthy; served `portal-D_eknnFb.js` matches the build and the previous `portal-CjuhnTiN.js` is gone; production smoke 3/3; Application Insights 21:55–22:07: no 5xx, no 429, one missing asset (an old tab). Rollback: `artifacts/api-a6ef47a.zip`.
- **30 November 2026, run from the package** (owner's go-ahead "Yes, set it up"): `WEBSITE_RUN_FROM_PACKAGE=1` set at 22:12:45 UTC, then `4c13dd0` deployed again twice. The first deploy (22:14:30) started before the deployment service had picked up the setting and still unpacked the files (`OutputPath /home/site/wwwroot`); the second (22:20:08–22:20:12) logged "Project type: Run-From-Zip" and "Updating /home/data/SitePackages/packagename.txt with deployment 20261130221905.zip". Its `az webapp deploy` call never returned (it waits on a status check), hence `--track-status false` in the printed command. Measured every 2 s: the site did not answer 22:20:34–22:22:57 (502, then time-outs); the app logged "Now listening" at 22:22:52. Before it the setting change and the first redeploy had restarted the app too (about 22:13–22:17), and the platform stopped and restarted the site once by itself at 22:09:52 (up again 22:11:34) after a start that had passed the 230-second limit. The switch also cut short a start already under way ("Container failed to remount volume" at 22:20:34). Afterwards: healthy; `portal-D_eknnFb.js` served; production smoke 3/3; Application Insights from 22:10: 476 requests, no 5xx, no 429, no missing assets.
- **30 November 2026, `7a4ed0e`** (owner's go-ahead "Deploy only", without the longer start limit; pushed to `combined-28nov` first): every start logs where it spent its time (Program.cs). 405 files, `artifacts/api-7a4ed0e.zip`; before it 123 unit and 600 integration tests (3 skipped). The first deploy run from the package from the start: `az webapp deploy --type zip --track-status false` 22:59:11–23:00:31 UTC (server step 23:00:14–23:00:18); new container 23:01:10, startup line "process began 23:02:08.40; Main after 1.7 s; listening after 43.2 s", probe passed 23:02:52, traffic moved 23:02:55, old container stopped 23:03:16. **No downtime:** 307 health checks 22:59:10–23:11:54, none failed. Production smoke 3/3; Application Insights from 22:58: 389 requests, no 5xx, no 429, no missing assets. Rollback: `artifacts/api-4c13dd0.zip`.
- **1 December 2026, `8fa84d2`** (owner's go-ahead "Yes, deploy"; pushed to `combined-28nov` first): household roles read the household before saving and reload the people lists only (I-29, part one), and opening registration says "Registration open" (I-32). `artifacts/api-8fa84d2.zip`, frontend and docs only. Deployed 06:31:43–06:32:59 UTC; startup line "process began 06:33:59.51; Main after 1.4 s; listening after 33.8 s"; the new `portal-B6os6xM7.js` served from 06:34:40. **No downtime:** 86 health checks, none failed. Production smoke 3/3; Application Insights: 146 requests, no 5xx, no 429, no missing assets. Rollback: `artifacts/api-7a4ed0e.zip`.
- **1 December 2026, `2d00f28`** (owner's go-ahead "Yes, deploy"; pushed to `combined-28nov` first): a household role no longer re-reads every group's lists (I-29, part two: a module that needs another is read again only when a collection it needs changed). `artifacts/api-2d00f28.zip`, 405 files, nothing from tests, AppHost or the e2e host; frontend and docs only. Before it: all frontend checks (new assertion in `checks/people.mjs`), formatting and routes; the browser run was skipped (864 MB free on the build machine), and no .NET tests (no API change). `az webapp deploy` 07:31:44–07:33:01 UTC; startup line "process began 07:33:48.24; Main after 1.0 s; listening after 32.2 s"; the new `portal-UFCZ7YU2.js` and `persist-Cr4KldYU.js` served from 07:34:29. **No downtime:** 84 health checks 07:31:44–07:35:12, none failed. Production smoke 3/3; Application Insights from 07:31: 161 requests, no 5xx, no 429, no missing assets. Seen live after the owner signed in again (the 8-hour sign-in from 23:28 UTC had ended at 07:28, before the deploy): on a fresh load of the new build, Hoda Abi Nader's role set to Mother and back to Spouse, 5 s apart, saved both times (POST 200) and showed at once; each save read the household and the household list again and no group list (85 group requests before and after). Rollback: `artifacts/api-8fa84d2.zip`.
- **1 December 2026, `8a9a432`** (owner's go-ahead "Yes, deploy"; pushed to `combined-28nov` first): the open seeding issues (I-30 a group or volunteer action reads only that group again; I-31 a refused save frees the form at once; I-14/I-28 a reload reopens the tab's parish; I-33; I-21 an event with a Liturgy plan is a Mass, New event offers "Mass or liturgy"; I-07 typed household town). `artifacts/api-8a9a432.zip`, 405 files, nothing from tests, AppHost or the e2e host; frontend and docs only. Before it: all frontend checks, routes and build, and the browser suite (61 passed, 1 skipped); no .NET tests (no API change). `az webapp deploy` 09:48:07–09:49:20 UTC; startup line "process began 09:50:35.42; Main after 1.7 s; listening after 33.7 s"; the new `portal-CUyBO4CU.js` served from 09:51:24. **No downtime, one slow answer:** 92 health checks 09:48:06–09:52:08, 91 answered; the one at 09:51:17, as traffic moved to the new container, took 7.4 s (the poll gives up at 5 s; the server logged 499). Production smoke 3/3; Application Insights from 09:48: 175 requests, no 5xx, no 429, no missing assets. Seen live: a reload kept Saint Elias Parish open (the first load of the new build started in Administration, since the old build stored nothing), and a Liturgy plan on Sunday Mass 6 December put it under Notices → Upcoming Masses. I-30, I-31, I-33 and I-07 rest on the checks and browser tests. Rollback: `artifacts/api-2d00f28.zip`.

## Google and Microsoft sign-in configuration (20–21 November 2026)

Configured by the Azure session with the owner's go-ahead. The secret never passed through the session: the owner created the Google client and stored its secret in Key Vault directly.

- **Google** (Google Cloud project "ParishLife", Google Auth Platform):
  - External audience, still in **Testing**: only listed test users can sign in.
  - "In production" needs the privacy and terms URLs on the Branding page, filled in and without the draft banner.
  - Web client "ParishLife web", client ID `156934952553-7p7fpvg3s5kj5lkcngftgs339aqbtan8.apps.googleusercontent.com` (public).
  - Redirect URI `https://parish-life.org/api/auth/external/callback/google`. Scopes `openid`, `email`, `profile`.
  - Secret: Key Vault `google-client-secret`, stored by the owner at 13:29 UTC on 19 November. `id-parishlife` has "Key Vault Secrets User" on that secret only.
  - App settings (20 November, 12:03:57 UTC): `ExternalSignIn__google__ClientId` and `ExternalSignIn__google__ClientSecret` = `@Microsoft.KeyVault(SecretUri=https://keyvault-parishlife.vault.azure.net/secrets/google-client-secret/)`. The reference shows `Resolved`, and capabilities report Google available.
  - **Live acceptance:** the owner's Google sign-up at 17:34:45–17:35:08 UTC:
    - `sign-up` 302 after Turnstile;
    - Google callback 302, then `complete` 302;
    - `auth/me` 200 and the portal loaded;
    - then `logout` 204.
    - A sign-in attempt just before it (17:34:22) correctly came back not linked.
  - Application Insights afterwards: only the start-up cancel exception.
- **Microsoft** (Entra app registration "ParishLife" in the subscription's tenant, created 19 November):
  - Application (client) ID `3fb431a8-e78f-4634-a87e-81de5940d686`.
  - Audience `AzureADandPersonalMicrosoftAccount`, `requestedAccessTokenVersion` 2.
  - Redirect URIs for both hostnames; optional ID-token claims `email` and `xms_edov`; delegated `openid`, `email`, `profile`.
  - **No secret exists** (0 client secrets).
  - Federated identity credential "id-parishlife-app-service" (20 November): issuer `https://login.microsoftonline.com/abfbf22a-4501-410d-99f1-cc1a921afad5/v2.0`, subject = `id-parishlife`'s object ID `cc0278ec-f74d-40b9-8e8b-0544e438a49b`, audience `api://AzureADTokenExchange`.
  - App settings (20 November, 18:05:04 UTC): `ExternalSignIn__microsoft__ClientId` and `ExternalSignIn__microsoft__UseManagedIdentityAssertion=true`, with no ClientSecret. Capabilities reported Microsoft available at 18:06:50.
  - **Live acceptance, personal Microsoft account** (owner, 21 November):
    - 14:30:46 UTC: `sign-up` 302 after Turnstile;
    - 14:30:49: Microsoft callback; the token endpoint `login.microsoftonline.com` answered 200 to the managed-identity client assertion; Graph userinfo 200;
    - `complete` 302, then `auth/me` 200 and the portal loaded.
    - This settles the open question: Microsoft accepts the managed-identity federated credential for a personal account at `common`.
    - A sign-in attempt just before it (14:30:09) correctly came back not linked.
- **Rollback:** remove the `ExternalSignIn__<provider>__*` settings. The provider disappears after the restart, and existing accounts keep working with their other sign-in methods.

## Turnstile switched on (19 November 2026)

Configured by the Azure session with the owner's go-ahead. There was no code change and no deploy. The secret key never passed through the session: the owner created the widget and stored the secret in Key Vault directly.

- **Cloudflare widget** (account that holds `parish-life.org`):
  - Created by the owner with Cloudflare's "Set up with Spin" dashboard flow. Spin's agent prompt was not used, because the widget and siteverify code already exist.
  - Hostnames: `parish-life.org` and the azurewebsites address, and nothing else. The owner confirmed in Hostname management that there is no `localhost` or `127.0.0.1`. The widget passed on the azurewebsites address at 11:10 UTC.
  - Site key (public): `0x4AAAAAAGIg3JWtHyFPWxXW`.
  - An earlier widget was created by mistake during setup and deleted at once, so its keys are void.
- **Key Vault `keyvault-parishlife`:**
  - Secret `turnstile-secret-key`, stored by the owner in the portal at 10:46:40 UTC.
  - The owner's account was granted "Key Vault Secrets Officer" on the vault (RBAC change) so it could store the secret.
- **App's access to the secret:**
  - `id-parishlife` was granted "Key Vault Secrets User" scoped to that one secret only.
  - The App Service `keyVaultReferenceIdentity` was changed from `SystemAssigned` (the app has no system identity) to `id-parishlife`.
- **App settings** (10:50:52 UTC, 15 settings in total; the app was serving again at 10:52:39):
  - `Turnstile__SiteKey` = the site key.
  - `Turnstile__SecretKey` = `@Microsoft.KeyVault(SecretUri=https://keyvault-parishlife.vault.azure.net/secrets/turnstile-secret-key/)`.
  - `Turnstile__ExpectedHostname` left unset.
- **Checks:**
  - The Key Vault reference status is `Resolved` (identity UserAssigned).
  - `GET /api/auth/capabilities` returns `turnstile.enabled: true` with the site key. `/health/ready` is Healthy.
  - `POST /api/auth/login` without a token returns 400 `turnstile_failed`. With a forged token, the app reached siteverify (200), which refused it, giving 400 `turnstile_failed`.
  - **Live acceptance:** the owner signed in on `parish-life.org` through the widget at 10:57–10:58 UTC. Siteverify answered 200, then `login` 202, `login/mfa` 200, and `auth/me`, `me/parishes` and `me/capacities` 200. This proves that the stored secret matches the widget.
  - Application Insights: no `turnstile_unavailable` 503s and no exceptions besides the start-up cancel. The only other error-range responses were the session's own probes and the start-up `robots933456.txt` 400.
- **Rollback:** remove the two `Turnstile__*` settings. The role grants and the identity setting can stay.
- **Rotating the secret:**
  1. In Cloudflare, rotate the secret key in the widget settings.
  2. Store it as a new version of `turnstile-secret-key`.
  3. Restart the app. Key Vault references are otherwise re-read about every 24 hours.

## Custom domain: `parish-life.org` (18 November 2026)

Set up by the Azure session at the owner's go-ahead for each change; no code change or deploy. The domain is registered in Georges's Cloudflare account. The Cloudflare changes were made in the dashboard through the browser pane, signed in by the owner, so no API token was used.

**Hostnames:**
- Bound in App Service: **`parish-life.org`** only.
- **`www.parish-life.org`** never reaches the app. Cloudflare redirects it, so it is not bound and is not in `AllowedHosts`.
- `AllowedHosts` (App Service setting, overrides `appsettings.json`): `parish-life.org;app-parishlife-gxcjhmgqagd7hhg0.francecentral-01.azurewebsites.net;localhost;127.0.0.1`. `appsettings.json` has the same value.

**Cloudflare DNS (zone `parish-life.org`):**

| Type | Name | Content | Proxy |
|---|---|---|---|
| A | `@` | `20.43.43.43` (App Service inbound IP) | DNS only |
| TXT | `asuid` | App Service `customDomainVerificationId` | DNS only |
| CNAME | `www` | `parish-life.org` | Proxied |

- The bare domain must stay **DNS only**, for two reasons:
  - The Azure-managed certificate is issued and renewed only while the name points straight at Azure.
  - With the proxy on, every visitor would reach the API from Cloudflare's addresses and share the per-address rate limits. Turning the proxy on needs a forwarded-headers code change first.
- **Redirect rule** "Redirect from WWW to root": request URL `http*://www.parish-life.org/*` → `https://parish-life.org/${2}`, 301, query string preserved. Cloudflare's template only matched `https://www.*`. Cloudflare rejects a pattern starting with `*`, so `http*://` is used. Its "may not be proxying traffic for http" warning on deploy is a false positive, because `www` is proxied.
- Not used: "Always Online" (could serve stale pages of a signed-in app), and the proxy on the bare domain. App Service's `httpsOnly` already redirects `http://parish-life.org` to https.

**Azure:**
- `az webapp config hostname add` at 21:34 UTC.
- Free App Service managed certificate: GeoTrust TLS RSA CA G1, valid 18 November 2026 – 19 May 2027, auto-renewed by Azure. Bound with SNI at 21:37:51 UTC.
- `AllowedHosts` setting at 21:37:13 UTC; the app restarted at 21:38:44.

**Checks:**
- `https://parish-life.org/` and `/public.html`: 200, Content-Security-Policy present. The certificate is trusted by Windows.
- `/health/ready` Healthy, and `/api/auth/csrf` 200 on the new name.
- `http://parish-life.org/` → 301 `https://parish-life.org/`.
- `https://www.parish-life.org/public.html?lang=ar` → 301 `https://parish-life.org/public.html?lang=ar`.
- The old azurewebsites address still works.
- Owner browser visit on `parish-life.org` at 21:43–21:44 UTC: `login` 202, `login/mfa` 200, `auth/me` 200, `logout` 204.
- Application Insights: 0 429s, no failed dependencies besides Key Vault's normal 401 challenge, only the start-up cancel exception.
  - The 400s for `GET /` on `parish-life.org` all fall between adding the hostname (21:34) and the restart with the new `AllowedHosts` (21:38:44). They were Azure's validation probes against the old host list. None occurred after the restart.
  - The only 404s were `api/public/homepage` and `api/public/app/manifest` (nothing published).
- **Not verified:** plain `http://www.parish-life.org` returned a blank page with a `Refresh` header and no Cloudflare headers, even when sent to Cloudflare's address. This points to an HTTP interceptor on the owner's network rather than Cloudflare; `https://www` redirects correctly. Re-check from another network.

**Later:** an email sender can use this domain (outside-services step). Turnstile has used it since 19 November; see "Turnstile switched on" above. For a custom domain on another name, repeat: TXT `asuid.<name>`, a DNS-only record to the app, `hostname add`, `ssl create`, `ssl bind --ssl-type SNI`, and `AllowedHosts`.

## Domain, certificate and HSTS check (22 November 2026, read-only)

Five read-only requests from the hardening run (Agent 08):
- **Certificate:** the chain is `CN=parish-life.org` ← GeoTrust TLS RSA CA G1 ← DigiCert Global Root G2, and verifies (`openssl s_client`: "Verify return code: 0").
  - Valid 18 November 2026 to 18 May 2027. The App Service managed certificate renews itself while the apex points straight at Azure.
  - TLS 1.3 was negotiated.
- **Redirects:**
  - `http://parish-life.org/` gives 301 to `https://parish-life.org/` (App Service `httpsOnly`).
  - `https://www.parish-life.org/` gives 301 to `https://parish-life.org/` (Cloudflare, over HTTP/2).
  - The apex is the one canonical host.
- **Live headers on the apex still come from the code before the hardening run:** HTTP/1.1, `Server: Kestrel`, `Strict-Transport-Security: max-age=2592000`.
  - The merged hardening code sends one year with `includeSubDomains` and no `Server` header (Agent 03). Those take effect on the next deploy.
  - After that deploy, check with `curl -sI https://parish-life.org/`.
  - HSTS preload is the owner's decision (hardening report 03).
- **HTTP/2 and request smuggling:**
  - The apex is served over HTTP/1.1 by App Service's front end, so HTTP/2 Rapid Reset (CVE-2023-44487) does not reach the app.
  - Kestrel comes from the .NET 10 runtime that App Service keeps patched. To see the exact patch, follow Agent 02's report, D8: expect 10.0.15 or later.
  - Kestrel refuses requests that carry both Content-Length and Transfer-Encoding.
  - Turning on HTTP/2 in App Service, or proxying the apex through Cloudflare, keeps patched platform defaults.
  - Proxying also needs the client-address change in Agent 03's handoff 2 in the same deploy, or every visitor shares one rate-limit bucket.
- **No WAF or CDN in front of the apex** (DNS only). See the hardening report 08, "Needs your action", for the Cloudflare proxy decision.

## Notes

- **Address routing:** the portal routes with `#/…` hashes, so no server-side fallback is needed. A future path-based route would need `MapFallbackToFile`.
- **Another custom domain:** add it to `AllowedHosts` in both the App Service setting and `appsettings.json` (see "Custom domain" above).
