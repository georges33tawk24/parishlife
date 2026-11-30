# ParishLife live seeding and audit — 29–30 November 2026 (parish-life.org, through the screens, super admin)

## Summary
- **Seeded in "Test Parish (demo)"** (under the test "Maronite Archeparchy of Beirut"): free coverage, settings in English and Arabic,
  public page, 14 people in 5 households with roles, the "Saint Mary Youth" ministry, 5 sacrament requests (one baptism in
  preparation), weekly Sunday Mass and Friday youth meeting (8 weeks each), the Youth retreat with an open 20-place registration,
  the Parish hall with one booking request, a fund and two gifts (USD and LBP), and a published notice.
- **Blocked:** every staff account (bishop, priests, office, treasurer, leaders, members) — the live site's Cloudflare check refuses an
  automated browser and passwords/codes are the owner's to type; so no appointments, office access, inbox message or guest request.
  Ministry members wait for the office-add fix to be deployed; the counting session needs a second counter.
- **Ready:** people and households, sacrament requests and preparation, calendar, registrations, facilities, notices, the public page.
- **Not ready:** saving under load on the live build (I-04/I-18: every save reloads ~70 lists and hits the rate limit), expired
  sessions (I-12), gift lines losing giver and fund (I-19), the ministry approval dead end (I-10/I-11).
- **Fixed locally, not deployed (d6aa664, 3d7f319):** I-02, I-03, I-04/I-18, I-09, I-10 (office add), I-12, I-13.
- **Fix first:** deploy those fixes; reproduce and fix I-19 locally; then I-11, I-15, I-16, I-21, I-07.

# Working log

## Map (step 1)
- Rail (super admin, no parish open): Inbox; Administration: Organizations, Registration, Parish follow-up, Analytics, Homepage, Appointments, Access and billing, Platform; My account. Expand all / Close all.
- Registration page: An archdiocese (register; super admin verifies) · A parish (under its archdiocese verified at once; then appoint its priest) · A bishop (propose; nominee accepts) · A priest or archdiocese staff · A parish administrator or office helper (office access with ticked permissions) · A person (pick parish, add) · A super admin.
- Existing live data (not touched): "Maronite Archdiocese of Beirut" (verified, 0 churches); "Saints Abda & Foucas" (verified, setup 5/9, placement + billing request to that archdiocese waiting).

## Seeding tracker
| Record | Status | Notes |
|---|---|---|
| Archdiocese "Maronite Archeparchy of Beirut" | Created | Registration → Register an archdiocese; verified from Organizations (evidence "test data") |
| Church "Test Parish (demo)" | Created | Registration → Register a parish under the archeparchy; verified at once; setup checklist opened by itself |
| Free coverage, all six modules | Created | Access and billing → Grant free coverage (no end date) |
| Parish settings: names EN/AR, rite, phone, office email (example.com), address EN/AR, Mass/confession/office times EN/AR, Mass languages, feast Saint Maron 02-09, clergy listed | Created | Parish switcher → Test Parish (demo) → name menu → Parish settings → Edit draft → Save draft |
| Public page published | Created | Parish settings → Publish ("Parish details published") |
| Map location | Not done | Optional in the task; the setup checklist lists it |
| People: 14 (Nassar ×5 incl. baby Yara 01/09/2026, Haddad ×4, Khalil ×3, Mourad, Saad) | Created | People → New parishioner; EN/AR names, birth dates, mobiles +961 71 000 001–009 for adults; Nour Saad has a second number +33 6 00 00 00 01; languages default Arabic (French not added) |
| Ministry "Saint Mary Youth" (EN/AR name and purpose) | Created | Groups → New group; approved as super admin (it starts as Draft) |
| Ministry members Joe, Maya, Elie, Nour | Blocked | Add member refused: "This ministry is not accepting new applications"; Open applications refused: "Record the actual eligibility and consent policy reference before approving and opening intake" |
| Baptism request, Yara Nassar (celebrant Father Daniel Khoury, 20/12/2026) | Created | Sacraments → New sacrament request; accepted (super admin for the priest) → In preparation, register preview shown |
| First communion: Karim, Lea, Sara, Tony (celebrant Father Daniel, 16/05/2027) | Partial | One submission, but the app opens one request per child (4 requests); all "Request received" |
| Calendar: weekly Sunday Mass, 8 Sundays from 6/12/2026, 10:00–11:00 (EN/AR) | Created | Calendar → New event, repeat 8 × 7 days, shown to parishioners and public |
| Calendar: Friday youth meeting, 8 Fridays from 4/12/2026, 18:00–19:30 (EN/AR) | Created | First attempt did nothing (expired session, I-12); created after signing in again |
| Calendar: Youth retreat, 13/02/2027 09:00–17:00 | Created | "Open registration: Yes" on the event created no form (I-15) |
| Registration: Youth retreat, 20 places, USD 25, ages 15–30, waiting list, consent wording | Created + opened | Registrations → New form; first save refused: "The ConsentText field is required" although marked optional (I-16) |
| Facility: Parish hall (space, 80 seats, 30 min set-up/clean-up, EN/AR) | Created | Facilities → Add facility |
| Booking: Parish hall for the Friday youth meeting of 18/12/2026, 25 people | Created (requested) | Facilities → Request; "It waits for a decision" |
| Fund: General parish fund | Created | Finance → New fund (needed first: the gift form had no fund) |
| Giving: USD 100 (Georges Haddad) and LBP 1,500,000 (Antoine Khalil) in counting session CS-20261130-35D18A | Partial | Counted; the session needs a second counter (a different person) before it closes and the gifts post |
| Notice to members: "First communion preparation starts in January" (EN/AR) | Created + published | Notices → New notice → Save draft → Publish; the list showed "Draft" ~40 s after publishing (reload throttled, I-18) |
| Public page | Verified | Directory lists Test Parish (demo); page shows "A Maronite parish in Beirut", Arabic name, phone, Mass times/Events/Requests tabs |
| Dashboard | Verified | 14 parishioners, 5 households, 1 reservation to decide, Sunday collection $100 (session open) |
| Households: Nassar (5), Haddad (4), Khalil (3), Mourad (1), Saad (1) | Created | Households → New household; shared address; roles set (head, spouse, son, daughter) in List view |

## Issue register
| ID | Module | Issue | Type | Severity | Steps | Expected | Actual | Blocked seeding? |
|---|---|---|---|---|---|---|---|---|
| I-01 | Sign-in | Cloudflare check fails in an embedded Chromium (Claude's built-in browser): "Verification failed" | Usability | Low | Open parish-life.org in an embedded browser, try to sign in | The check passes or offers another way | "Verification failed"; sign-in impossible there | No (switched to Chrome) |
| I-02 | Administration / setup checklist | "Open Access and billing" from a church's setup checklist opens the page on another church (Saints Abda & Foucas), not the one being set up | Broken | High | Register Test Parish (demo) → checklist → 1. Modules → Open Access and billing | The page opens on Test Parish (demo) | It opens on Saints Abda & Foucas; coverage or office access could be granted to the wrong church | No (changed the dropdown by hand) |
| I-03 | Parish settings | "Archdiocese, as declared" shows "—" for a church registered under an archdiocese; the page never says which archdiocese the church is under | Incomplete | Low | Register a church under an archdiocese → Parish settings | Shows the archdiocese it is under | "—" | No |
| I-04 | Saving (all modules) | After any save the portal reloads every module of the church (~70 requests: sacraments ×7, finance, facilities, music…); the API allows 200 requests a minute per address, so a third quick save is refused (429) and the form hangs until the window passes | Broken | High | People → New parishioner → Save & add next three times within a minute | Each save reloads only what changed; data entry is not throttled | 429 on people/photos and plans after the 3rd save; form waits ~40 s | Slowed (paced at one save per ~25 s) |
| I-05 | People | One save takes 5–10 s: POST 0.2 s, then facts read/write, then people list, all facts (1.2–2.3 s) and the duplicate check (2.2–2.6 s for 3 people) | Usability | Medium | Save a parishioner | About a second | 5–10 s with the button disabled | No |
| I-06 | Accounts (by design) | The office cannot create a sign-in account for someone (e.g. an elderly parishioner); every account must sign up itself, through Cloudflare, with its own email code | Missing | Medium | Registration / People | An invitation that the person completes, or office-assisted sign-up | Only self sign-up | Yes (staff accounts) |
| I-07 | Households | Town is required but the list holds only six Baabda-area towns (Hadath, Baabda, Hazmieh, Louaizeh, Furn el Chebbak, Ain el Remmaneh); a Beirut church cannot record Beirut or Achrafieh | Incomplete | Medium | Households → New household → Town | Towns for the church's area, or free text | Six fixed towns | Partial (nearest town chosen) |
| I-08 | Households | New members start as "Not recorded"/"Other relative"; roles are set one by one in List view, each save reloading the page (≈15 s per member to stay under the rate limit) | Usability | Low | Create a household → List | Roles chosen while creating the household | One dropdown per member afterwards | No |
| I-09 | Groups | Opening a group right after creating it shows "Group not found — This group no longer exists" (the card links to a temporary id, #/groups/gmx2fznshbmk); it opens after reloading the page | Broken | High | Groups → New group → Create → click the new card | The new group opens | "Group not found" | No (reloaded) |
| I-10 | Groups | The office's "Add member" is refused while the ministry is not open to applications, and opening applications first needs an eligibility/consent policy reference the screen never asks for | Usability | High | Approve a new ministry → Add member → choose people → Add selected people | The office adds people it chose | "Not done: not accepting new applications"; then "Record the actual eligibility and consent policy reference…" | Yes (members) |
| I-11 | Groups | Once approved, a ministry cannot be edited ("Only a draft may be edited"), so a ministry approved without an eligibility/consent policy reference can never open applications; the New group form does not ask for that reference | Missing | Medium | New group (no policy reference) → Approve → Edit → add the reference → Save | The reference can be added (or is asked for before approving) | "Changes were not saved: Only a draft may be edited" | Yes (members, until the office-add fix is deployed) |
| I-12 | Session | When the session expires the page keeps showing everything and saves silently do nothing ("Create event" with no message); only a reload shows the sign-in page | Broken | High | Stay signed in for hours, then Calendar → New event → Create event | "Your session ended — sign in again" | Nothing happens, no message | Yes (until reloaded and signed in) |
| I-13 | Registrations (live build) | The registrations module reads each event's registration one by one (8 Sunday Masses → 8 GETs, all 404) | Usability | Medium | Open the calendar after creating repeated events | One read | One request per event | No |
| I-14 | Shell | Reloading the page sends a super admin back to Administration: the open church and page are lost | Usability | Low | Super admin in a church → any page → reload | Same church and page | ParishLife administration → Organizations | No |
| I-15 | Calendar / registrations | "Open registration for this event? Yes" when creating an event did not create the registration form ("Yes creates its registration form as a draft") | Broken | Medium | Calendar → New event → Open registration Yes → Create → Registrations | A draft form for the event | No forms | No (created under Registrations) |
| I-16 | Registrations | "Consent wording (if required)" looks optional, but saving without it fails with "The ConsentText field is required" (raw field name) | Broken | Medium | Registrations → New form without consent wording → Create form | Saved, or the field marked required with a plain message | "Changes were not saved: The ConsentText field is required." | No (wording added) |
| I-17 | Shell | Error pop-ups stay on screen after the problem is solved and across pages until closed by hand | Usability | Low | Any refused save, then fix it | The pop-up goes when the save succeeds | It stays | No |
| I-18 | Saving (live build) | Creating repeated events and registration forms reached the 200-a-minute limit again (245 requests in 30 s, 40 refused); the page sat on a loading skeleton for ~40 s | Broken | High | Calendar: create repeated events, open Registrations | Smooth | 429s, frozen skeleton (same cause as I-04, fixed locally) | Slowed |
| I-19 | Giving | After a full reload both gifts in the counting session show no giver (the note "Envelope (demo gift)" and "Unattributed cash" instead of Georges Haddad and Antoine Khalil) and a raw fund id (23b513eb-9d54-…) instead of "General parish fund"; right after saving, the second gift had shown its giver and fund correctly. The server validates fund and person on every line, so the page most likely sent stale values (the fund's temporary id right after creating it, and no person). Needs a local reproduction | Broken | High | Open a session → Add a gift (fund, giver, amount, note) → Save & add next → add a second | Each row shows giver and fund names | Row 1: note as giver, fund id | No |
| I-20 | Giving / finance | A new church has no fund, and the gift form's empty Fund list ("Nothing matches") does not say to create one under Finance | Usability | Medium | New church → Giving → Open a session → Add a gift | A default fund, or a link to create one | Empty list | Partial (fund created first) |
| I-21 | Calendar / notices | The New event form offers only "Parish activity" or "Appointment"; a weekly Mass created there is not a Mass, so Notices shows "No upcoming Masses in the calendar" and the bulletin has no Mass times from it | Missing | Medium | Calendar → New event (Sunday Mass) → Notices | Sunday Mass listed under Upcoming Masses | "No upcoming Masses in the calendar" | Partial |
