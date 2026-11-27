# 4chits Web App — Decisions Log

This file records every product/technical decision made during Phase 0 discovery and building, per the build prompt in `BUILD_PROMPT.md`. Each entry: date, topic, options considered, decision, reasoning.

---

## Phase 0: Discovery

### Round 1 — Players
_Status: decided — 2026-10-12_

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Who is it for | Friend groups / Families / College students / General-mixed | **General/mixed audience** | User's choice — broadest audience over a narrow persona. |
| Age range | All ages / Teens+ / Adults only | **All ages, family-friendly** | No mature content needed; keeps door open to family audience; no age-gate complexity. |
| Geography | India-only / India-first-don't-block / Global-from-day-one | **India-first, don't block others** | Best latency for the likely core audience (India) without technically excluding anyone. |
| Language | English only / English+Hindi toggle / English+Hinglish / Hindi only | **English + Hinglish** | Matches existing landing page voice; avoids building a full translation/i18n layer for v1. |

**Consequence for later phases:** game copy and voice lines should read natural to a general, English/Hinglish-comfortable audience; no content moderation beyond basic abuse reporting is required yet; first video/game server region should be India (e.g. Mumbai), with the architecture left open to add regions later; no language switcher UI needed in v1.

### Round 2 — Game rules
_Status: decided — 2026-10-12_

**Rule variant — researched, not assumed.** User asked for the real traditional rules (not the originally-drafted guess) with a time limit applied. Research found genuine regional disagreement on *who guesses the Chor*:
- Variant A (Mantri guesses): described on [Bharatiya Khel](https://bharatiyakhel.in/raja-mantri-chor-sipahi-ram-laxman-seeta-devi/). Raja reveals, calls on Mantri, Mantri points to who they think is the Chor among the remaining two.
- Variant B (Sipahi guesses): documented on [Wikipedia](https://en.wikipedia.org/wiki/Raja_Chor_Mantri_Sipahi) and independently matched by an unrelated dev's [GitHub implementation](https://github.com/AR0714/RAJA-MANTRI-CHOR-SIPAHI). Raja reveals, calls on Sipahi, Sipahi reveals, then Sipahi guesses the Chor among the remaining two (Mantri/Chor).

**Decision: Variant B (Sipahi guesses).** Two independent sources agree on it, and Wikipedia treats it as the documented/canonical version. If this doesn't match the user's own childhood version, it's a straightforward swap (change which role has the "guesser" behavior) — flagged to user, not yet confirmed as final.

**Final round flow:**
1. Deal 4 chits secretly (server-side).
2. Raja revealed to all.
3. Raja "calls" the Sipahi → Sipahi revealed.
4. **60-second interrogation** of the two still-hidden players (Mantri, Chor) — user chose 60s over the originally-proposed 45s.
5. Sipahi accuses one of the two.
6. Reveal + score:
   - Raja: always 1000.
   - Mantri: fixed 800 (not a guesser in this variant).
   - Correct accusation: Sipahi keeps 500, Chor stays 0.
   - Wrong accusation (i.e. Sipahi accused the Mantri): Sipahi and Chor swap (Sipahi→0, Chor→500) per Wikipedia, **plus house rule**: wrongly-accused Mantri gets a +300 bonus (800→1100) — carried over from the original build prompt's house rule, remapped from Mantri-guesses to Sipahi-guesses structure since it's the same "falsely accused innocent" situation either way.

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Rounds per match | 10 fixed / 5 / 20 / host chooses | **Host chooses at room creation** (5/10/20 offered) | Flexibility for different group sizes/time budgets; adds one setup screen for the host. |
| Interrogation timer | 45s / 30s / 60s / untimed | **60 seconds** | More room for real back-and-forth bluffing than the originally proposed 45s. |
| Match tie-break | Sudden-death round / tie stands / highest single round | **Sudden-death extra round** | Keeps a single clear winner, matches user's pick (recommended option). |

### Round 3 — Video
_Status: decided — 2026-10-12_

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Camera default | Camera-on-default+audio-fallback / Camera-required / Audio-only-no-video | **Camera on by default, audio-only fallback allowed** | Keeps the "face-time bluffing" core pitch, without hard-blocking players with a broken camera. |
| Bad network handling | Auto-drop-to-audio-with-warning / Let-it-degrade-naturally / Kick-to-reconnecting-screen | **Auto-drop to audio-only + on-screen warning** | LiveKit supports this natively; avoids confusing frozen video tiles. |
| Privacy disclosure | Live-only-never-recorded / Same-plus-log-connection-diagnostics | **Live only, never recorded, clearly stated** | Matches "no recording/replays" already out of scope; simple one-line disclosure before camera permission prompt. |
| Camera permission timing | Explain-then-prompt-before-joining / Prompt-on-page-load / Separate-audio-only-join-button | **Explain first, then prompt right before joining a room** | Context before a permission prompt meaningfully increases Allow rates vs. a surprise prompt. |

**Consequence for later phases:** video tile UI needs a clear "audio-only" state (not just a frozen frame) for both voluntary fallback and auto-degradation; lobby/pre-join screen needs a short privacy line + camera/mic permission trigger; LiveKit's adaptive simulcast/degradation settings should be enabled by default.

### Round 4 — Rooms and joining
_Status: decided — 2026-10-12_

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Joining method | Code+link / link-only / code-only | **Both room code and shareable link** | Link is easiest for WhatsApp sharing; code is a fallback if a link misbehaves on someone's device/browser. |
| Player leaves mid-match | Pause+wait-with-timeout / end-match-immediately / host-adds-replacement | **Pause and wait, with a 60s grace period** (see below), host decides after timeout | Avoids ending a whole match over a brief wifi blip; mid-match replacement deferred as too complex for v1. |
| Game URL | play.4chits.com / 4chits.com/play / app.4chits.com | **play.4chits.com** (my recommendation, used since user had no preference) | Clean separation between the static marketing site and the real-time app; easier to deploy/scale independently. |
| Reconnect grace period | 30s / 60s / 2min | **60 seconds** | Long enough for a quick wifi hiccup, short enough other players aren't stuck waiting. |

**Consequence for later phases:** lobby needs a visible room code + "copy link" button; game server needs per-player disconnect/reconnect handling with a 60s timer before prompting the host for a decision (end match / continue without them); DNS + hosting setup will need a new `play.4chits.com` subdomain added to Namecheap, pointed at wherever the game server/frontend is deployed (separate from GitHub Pages, which only serves the static landing page).

### Round 5 — Look and feel
_Status: decided — 2026-10-12_

**Theme extracted from `landing/styles.css`** (shown to user before use, per build prompt rule):
purple-900 `#2e1a47`, purple-700 `#4a2a7a`, purple-600 `#6b3fa0` (primary), purple-500 `#8b5fc0`, purple-100 `#f1e9fb`, gold `#e8b64f` (accent), ink `#1d1626`, paper `#fffaf3`; system font stack (no custom webfont); 16px border radius; chit = dashed purple border/light fill when hidden → solid purple fill + white text on reveal.

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Theme carry-over | Same-palette-throughout / more-vivid-during-gameplay | **Same palette throughout** | Brand consistency from landing page through live gameplay. |
| Sound | SFX-only / SFX+music / no-sound | **Sound effects only** (card flip, reveal chime, timer tick) | Reinforces key moments without needing to source/license music. |
| In-game name | Just-"4chits" / "4chits: Raja Mantri Chor Sipahi" subtitle | **"4chits: Raja Mantri Chor Sipahi"** | Spells out the actual game for sharing/search context. |
| Icon/favicon | Reuse-existing-"4"-mark / design-new-chit-motif-icon | **Design a new icon** (chit/scroll motif) | More distinctive for the game specifically — **action item**: needs original artwork before launch, not blocking earlier build phases. |

**Consequence for later phases:** reuse the existing CSS custom properties as the game's theme file directly (no new palette to invent); need a short SFX asset list (flip, reveal chime, timer tick, maybe accusation "gasp") sourced from a royalty-free library; "4chits: Raja Mantri Chor Sipahi" used in page titles/share previews; new icon design is a pre-launch to-do, tracked separately so it doesn't block earlier phases.

### Round 6 — Money and limits
_Status: decided — 2026-10-12_

**Flagged risk:** user's budget answer (under $20/month) and launch-size answer ("could go viral") directly conflict — usage-based billing (LiveKit minutes, hosting) could spike into a large surprise bill under real viral traffic with no cap in place. Flagged to user per build-prompt rule rather than silently picking a default.

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Monthly budget | <$20 / $20–100 / $100+ | **Under $20/month to start** | Matches a friends-and-family beta; LiveKit Cloud + Render/Railway free tiers cover this comfortably at low usage. |
| Monetization direction | Not sure yet / Ads / Cosmetic purchases | **Ads** (same model as the landing page) | Doesn't change the v1 build (payments/accounts still out of scope), but confirms the direction for later. |
| Expected launch size | <50 friends-and-family / few hundred / unknown-could-go-viral | **Unknown — could go viral** | Honest uncertainty; conflicts with the <$20 budget above, see flagged risk. |
| **Viral cost protection** | Hard auto-cap / accept risk / raise budget ceiling now | **Approval gate: pause and ask user before any budget increase** | User wants to be asked before spend increases rather than either an automatic cap that turns away players, or an automatic bill increase with no checkpoint. |

**Consequence for later phases:** need a billing/usage alert (e.g. LiveKit usage dashboard + a budget-alert webhook or cron check) that, when nearing the $20 ceiling, (a) stops new rooms from being created with a "temporarily full, check back soon" message, and (b) notifies the user directly (not silently raising spend or silently blocking) so they can explicitly approve a higher ceiling if they choose to. This needs building before any public/social sharing of the game link — must not launch without this safeguard in place given the viral uncertainty.

### Round 7 — Launch
_Status: decided — 2026-10-12_

**Flagged overlap:** "add Play now link as soon as technically live" vs. the Round 6 budget safety gate and the "just you + 3 friends" beta plan weren't sequenced together. Resolved below.

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Timeline | No-fixed-deadline / 2-4 weeks / 1-3 months | **No fixed deadline, steady progress** | Avoids pressuring skipped test checkpoints between build phases. |
| First beta testers | You+3 friends / small waitlist group / everyone at once | **Just you + 3 friends** | Smallest real test (exactly the 4 players needed), easiest to debug directly. |
| Waitlist email usage | Hold-then-batch / email-everyone-immediately | **Hold until stable beta, then email in batches** | Avoids inviting people into something still breaking; controls load. |
| Landing page "Play now" link | Add-immediately-once-technical / wait-for-safety-gate | **Wait for the budget safety gate to be built first, then add the link** | Resolves the overlap — avoids a public link existing with no spend-protection in place yet. |

**Consequence for later phases:** build order must put the budget safety gate (from Round 6) before the landing-page "Play now" link goes in — tracked explicitly so it isn't skipped under "no fixed deadline" pressure; beta rollout is staged (you+3 friends → waitlist batches → public link) rather than one flip of a switch.

### Round 8 — Tech stack
_Status: decided — 2026-10-12_

**Research done before asking** (pricing/free-tier terms verified live rather than from memory, since they change often):
- LiveKit Cloud free (Build) tier: 5,000 WebRTC minutes/month, 100 concurrent connections — covers roughly 60 twenty-minute 4-player matches/month. Next tier (Ship) starts at **$50/month minimum** — a real cliff, not a small increment. [livekit.com/pricing](https://livekit.com/pricing)
- Render free web service: sleeps after 15 min idle, ~1 min cold-start on next connection/request. [render.com/docs/free](https://render.com/docs/free)
- Railway no longer has a real ongoing free tier (30-day trial + $5 credit, then $1/month credit after) — ruled out as the "free" fallback it was originally proposed as. [agentdeals.dev/vendor/railway](https://agentdeals.dev/vendor/railway)

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Frontend framework | Vite+React / Next.js | **Vite + React + TypeScript** (user: no preference, used recommendation) | No SEO/content-indexing need (game is behind room codes) — Next.js's main advantages don't apply here. |
| Realtime layer | Socket.IO / raw WebSockets (`ws`) | **Socket.IO** | Built-in reconnection + room grouping directly matches the 60s reconnect grace period already decided — no need to hand-build that logic. |
| Video provider | LiveKit Cloud / reconsider alternatives (Daily.co etc.) | **LiveKit Cloud**, confirmed after seeing real pricing | Free tier comfortably covers beta; open-source means self-hosting is a genuine future escape valve if the $50/mo cliff ever becomes a real problem. |
| Game server hosting | Render free (accept cold starts) / small paid tier from day one | **Render free tier, accept occasional ~1 min cold starts** | User's explicit choice, made with full knowledge of the cold-start UX risk. |

**Consequence for later phases:** must build a clear "waking up the game server, one moment..." loading state for the cold-start case (not a silent/confusing delay), since free-tier sleep was accepted knowingly; LiveKit's $50/mo cliff is the concrete number behind the Round 6 "ask before raising budget" approval gate — crossing 5,000 WebRTC minutes/month is the trigger point to watch for, not a vague "if it gets expensive" feeling.

---

## Build Phase 1 kickoff — corrections before coding

_Status: decided — 2026-10-15_

**Correction to Round 4 (Rooms/joining):** `play.4chits.com` is not possible from the same repo as the landing page — GitHub Pages allows only one custom domain per repository. [Confirmed via GitHub community discussion.](https://github.com/orgs/community/discussions/164202)

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Subdomain fix | Separate repo for play.4chits.com / switch to 4chits.com/play path / move to Vercel/Netlify | **Switch to `4chits.com/play` (path-based)** — reverses the Round 4 URL decision | User's choice — stays in one repo/one service rather than adding a second repo or a new hosting provider. |
| Testing method | Live deployed link, no installs / also set up local Node.js+editor | **Live link only** — every phase ends with a real URL to open in the browser | Matches the user's no-terminal, no-local-setup situation; identical pattern to how the landing page was tested. |

**Consequence:** the GitHub Actions workflow must build the game frontend and merge it with the landing page into one combined Pages deployment, with the game served under `/play/`. The Vite build needs `base: '/play/'` configured so its assets resolve correctly at that path. Phase 1 code is still handed over as source files (not a pre-built app) — GitHub Actions does `npm install`/`npm run build` automatically on every push, so no Node.js install is ever needed on the user's computer.

## Phase 0 Summary (all 8 rounds complete)

**Audience:** general/mixed audience, all ages/family-friendly, India-first but not blocked elsewhere, English+Hinglish voice.

**Game rules (researched, not assumed):** Sipahi guesses the Chor (not Mantri) — Raja reveals → calls Sipahi → Sipahi reveals → 60s interrogation of Mantri+Chor → Sipahi accuses → score (Raja 1000 fixed, Mantri 800 fixed, correct guess: Sipahi 500/Chor 0, wrong guess: Sipahi/Chor swap + wrongly-accused Mantri gets +300 bonus). Host picks 5/10/20 rounds per match; ties broken by one sudden-death round.

**Video:** camera-on by default with audio-only fallback; LiveKit auto-degrades to audio-only on bad networks with an on-screen warning; "live only, never recorded" disclosed before a just-in-time permission prompt.

**Rooms:** join via code or link; disconnect triggers a 60s pause-and-wait before the host decides; lives at `play.4chits.com`.

**Look and feel:** reuses the landing page's exact purple/gold theme and CSS tokens; sound effects only (flip/chime/timer); titled "4chits: Raja Mantri Chor Sipahi"; needs a new chit/scroll-motif icon before launch (not blocking earlier build phases).

**Money:** budget under $20/month to start; monetization direction is ads (later, not in v1 build); **flagged risk** — "could go viral" vs. a <$20 budget — resolved with an approval-gate safeguard: pause new rooms + ask the user before any spend increase, rather than auto-capping or auto-spending. This safeguard must be built before the landing page's "Play now" link goes live.

**Launch:** no fixed deadline; beta starts with the user + 3 friends; waitlist emails held and sent in controlled batches once stable; "Play now" link added to the landing page only after the budget safety gate exists.

**Tech stack:** Vite + React + TypeScript frontend; Socket.IO on a Node.js/TypeScript server for realtime game state (server deals chits — clients never see hidden roles); LiveKit Cloud for video/audio; Render free tier for server hosting (cold starts accepted knowingly, needs a loading state built).

**Two things flagged and resolved during this phase, not silently decided:** the viral-traffic-vs-budget risk (Round 6), and the "Play now" link needing to wait for the budget safety gate (Round 7).

**Say "start building" to move into build phases**, or raise anything above you want to revisit first.

## Phase 1 build log — app shell and theme (complete, awaiting test confirmation)

Built the actual Vite + React + TypeScript app at `game/frontend/`, following the Phase 0 decisions above.

**What's in this phase:**
- App shell with the "4chits" header, served at `4chits.com/play` (Vite `base: '/play/'`, React Router `basename="/play"`).
- `theme.css` ports the landing page's exact CSS custom properties (same purple/gold palette, same fonts) — no new colors invented, per the Round 5 "same palette throughout" decision.
- Five placeholder screens, routed but not yet wired to a real server:
  - `/` — enter a display name (saved for the browser tab only, via `sessionStorage`), then choose Create or Join.
  - `/create` — pick rounds per match (5/10/20, per Round 2), generates a fake local room code.
  - `/join` — type a room code (any code is accepted for now).
  - `/lobby/:roomCode` — shows the room code, a "copy invite link" button, and a player list containing just you.
  - `/game/:roomCode` — placeholder "game arrives in Phase 3" screen, confirms routing works end-to-end.
- Nothing here talks to a real server yet. No other players can actually join. That's intentional — Phase 2 adds the real multiplayer server and room syncing.

**Build verified:** `npm run build` inside `game/frontend` compiles cleanly (TypeScript + Vite, no errors).

**Infrastructure change:** `.github/workflows/deploy-pages.yml` now builds `game/frontend` on every push (via `npm ci && npm run build`) and combines its output with `landing/` into one deployed site — landing page at the domain root, game app under `/play/`. This replaces the earlier version of the workflow that only deployed `landing/`.

**Still outstanding before this phase is "done":** the user needs to upload these new/changed files to GitHub and confirm the Actions run succeeds, then test `4chits.com/play` live in at least two different browsers (per BUILD_PROMPT.md's end-of-phase rule) before Phase 2 (real server/rooms/lobby) begins.

**Phase 1 confirmed working (user-tested, live at `4chits.com/play`).** Hit two real deploy issues along the way, both fixed in the workflow rather than by hand-editing the repo:
- `actions/setup-node`'s dependency cache pointed at `game/frontend/package-lock.json` and failed with "paths were not resolved" — removed the cache step (it's a speed optimization, not required).
- A GitHub web-UI upload nested the frontend one level deeper than intended (`game/game/frontend` instead of `game/frontend`). Rather than require delicate manual folder surgery, the workflow now searches the repo for `game/.../frontend/package.json` at build time and uses whatever path it actually finds — resilient to this kind of upload mistake happening again. The stray duplicate `game/game` folder is still sitting in the repo (harmless, cosmetic) and can be cleaned up later via GitHub's web code editor.

**Phase 1 is complete.** Moving to Phase 2: the real multiplayer server (rooms, lobby sync, reconnect handling) per BUILD_PROMPT.md's phase structure.

## Phase 2 kickoff — rooms/lobby/server decisions

| Question | Options considered | Decision | Why |
|---|---|---|---|
| Host leaves lobby before starting | Room closes immediately / host role transfers to another player | **Room closes immediately** — everyone else is returned to the home screen with a message | Simplest to build correctly; matches a no-accounts casual game. Host-transfer can be revisited later if it's actually missed. |
| Refresh/brief disconnect in lobby or game | Reconnect to the same seat (uses the Phase 0 60s grace period) / always treated as a new join | **Reconnect, same seat** | Consistent with the Round 4 Phase 0 decision; avoids a refresh bumping someone from a full room or duplicating them. |
| Empty room cleanup | 5 minutes / 30 minutes | **5 minutes** | Keeps the free-tier server's memory tidy; nobody realistically returns to an empty room after that. |
| Render cold-start wait (up to ~1 min) | Simple themed message + spinner / skip for now | **Simple themed message + spinner now**, e.g. "Waking up the game table… this can take up to a minute." Phase 5 can make it fancier. | Functional and on-brand now without blocking Phase 2 on visual polish. |

**Consequence:** the server needs per-player reconnect tokens (not just a display name) so a refresh can be matched back to the same seat, and a periodic cleanup sweep for empty rooms. The frontend needs a "connecting to server" state that shows the cold-start message whenever the socket isn't connected yet, not just on first load.

**What Phase 2 builds:** a Node.js + Socket.IO server (`game/server/`), deployed to Render's free tier (per Phase 0's tech-stack decision), that actually creates rooms with real codes, syncs the lobby's player list live between browsers, and starts the match for everyone at once once 4/4 players are present. Full card-dealing gameplay is still Phase 3 — Phase 2 only makes the lobby real.

## Bug found and fixed — stale-copy deploy from the duplicate folder

While wiring up the real Render server URL, discovered the Phase 1 web-UI upload nesting bug (noted earlier as "harmless, cosmetic") was **not actually harmless**. The real scaffold (`App.tsx`, `main.tsx`, `theme.css`, `vite.config.ts`, etc.) had landed at `game/game/frontend/`, not `game/frontend/`. The Phase 2 zip then added its new files (socket client, updated pages) to the *correct* `game/frontend/` path — which left two incomplete, out-of-sync copies: `game/frontend/` (Phase 2 files, missing the Phase 1 scaffold, wouldn't even build) and `game/game/frontend/` (full Phase 1 scaffold, but the old pre-networking pages). The deploy workflow's "find the frontend folder" step picked whichever one `find` happened to list first — non-deterministic, and silently wrong.

**Fix:** merged the real scaffold files from `game/game/frontend/` into `game/frontend/` (keeping the Phase 2 versions of the pages and the new lib files), verified the merged result builds and passes the same Playwright multiplayer test as before, and hardened the workflow's folder-finder to deterministically pick the **shortest path** match instead of just the first one `find` returns — so even if a duplicate nested folder reappears, the correct top-level copy always wins, and every candidate found is now printed in the Actions log for visibility.

**Still recommended (not blocking):** delete the leftover `game/game/` folder from the repo via GitHub's web code editor (press `.` on the repo page) next time there's a spare few minutes, now that nothing depends on it.

**Also set this phase:** `game/frontend/src/lib/socket.ts`'s `SERVER_URL` now points at the real deployed Render service: `https://fourchits.onrender.com`.

---

## Phase 2 completed + Phase 3 kickoff (2026-11-27)

**Phase 2 confirmed working live** (user-tested with a second device: live lobby, start, refresh-rejoin). Two post-launch fixes shipped: (1) `404.html` fallback in the Pages workflow so invite links like `/play/join?code=XXXX` don't 404 (GitHub Pages SPA deep-link problem); (2) display-name field on Join/Create pages + join code prefilled from `?code=`, because invitees arriving by link skip the home page. Render server live at `https://fourchits.onrender.com`. Claude sessions on the user's PC can now push to GitHub directly (Git credentials saved) — no more zip uploads.

**Reversal of an earlier sequencing decision (user-initiated):** video is NO LONGER deferred to Phase 4. The user wants video from the start of the game so the 4 players see each other (private rooms only, joined by code/link — NOT random-stranger matching like Omegle; confirmed earlier today). Video therefore ships with Phase 3 as the way players question each other, no text chat. Phase 4 is folded into Phase 3. Existing video decisions still apply: camera on by default, audio-only fallback, "live only, never recorded" disclosure before the permission prompt, LiveKit Cloud (free tier 5,000 min/month — the $50/month cliff and budget gate still apply).

| Question | Decision |
|---|---|
| Interrogation medium | Video/audio only (no text chat) |
| When Sipahi can accuse | Any time during the 60s; if time runs out with no pick, short 10s grace period to choose |
| Round progression | Scores shown, next round auto-starts after ~8s |
| Role dealing | Fully random each round (server-side shuffle; hidden roles never sent to other clients) |

### Phase 3 built (2026-11-27) - notes
- **Engine:** `game/server/src/game.ts` (pure rules, 21 unit tests in `game.test.ts`) + `test-game.mjs` (4 real socket clients play a full match, check private views, pause/rejoin, early end). Run `npm test` / `npm run build && node test-game.mjs` in `game/server`.
- **Anti-cheat:** each player only ever receives their own role plus roles already revealed (Raja after reveal, Sipahi after reveal, everyone at round result). Only the Sipahi gets accuse targets, only Mantri/Chor.
- **Flow:** Raja taps reveal -> Sipahi taps reveal (each auto-reveals after 20s if idle) -> 60s interrogation (accuse any time) -> 10s grace -> if still no pick the server picks randomly so the game can't stall -> scores -> auto-next after 8s. Tie after the last round -> sudden-death rounds until one leader.
- **Disconnects mid-game:** the game clock freezes while any player is missing (60s grace to rejoin same seat). **Deviation from Phase 0 "host decides end/continue":** with exactly 4 roles the game cannot continue without a player, so if they don't return (or leave on purpose) the match simply ends for everyone with no winner.
- **Video (LiveKit):** server issues a per-room token (`get_video_token`) using `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` env vars on Render (secret never in the repo or browser). Pre-join explanation card ("live with the 3 others only, never recorded") -> user taps -> browser permission prompt. Camera off/denied -> audio-only; weak connection warning; adaptive quality on. If the env vars are missing the game still works and says video isn't switched on.
- Not yet built: sound effects (Phase 5), budget safety gate (Phase 5).

**Phase 3 confirmed working live (user-tested with 4 players incl. video, 2026-11-27).** Added a lobby fix so a host whose connection blips retakes their seat and can still press Start.

## Phase 5 kickoff (2026-11-27)
Scope: budget safety gate (must exist BEFORE the landing-page "Play now" link), sound effects, new chit/scroll icon, polish. Already decided earlier: budget < $20/month; gate = pause new rooms + ask the owner before any spend increase; LiveKit free tier 5,000 min/month then a $50/month cliff.

| Question | Decision |
|---|---|
| When to pause NEW rooms | At **80%** of the LiveKit free allowance (4,000 of 5,000 min). Games already running continue; video tokens stop at 100% (5,000). |
| How the owner is told / approves more | **Private admin page** `https://fourchits.onrender.com/admin` (protected by `ADMIN_KEY` env var on Render): shows usage, pause/resume new rooms, set minutes used (to match the LiveKit dashboard), change allowance/pause %. No email alert for now. |
| Sound effects | **Generated in code** (Web Audio): flip, caught chime, wrong buzz, timer tick (last 10s), gasp, win jingle. "Sounds on/off" toggle, remembered per browser. |
| "Play now" link on landing page | **Built but hidden** until the owner says the 4-friend beta went well. To launch: set `PLAY_NOW_ENABLED = true` in `landing/script.js` and push. |

### Phase 5 built (2026-11-27) - notes
- **Meter:** `game/server/src/usage.ts` (+ 9 unit tests) estimates participant-minutes by timing each player's video session (starts when a LiveKit token is issued, stops on leave/disconnect/match end +20s). It is an ESTIMATE: Render's free tier can restart and forget it, so the admin page lets the owner type in the real number from the LiveKit dashboard. Resets each calendar month (UTC). Saved to `usage-state.json` on the server's disk (also lost on a Render redeploy).
- **Gate:** `create_room` refuses with "The table is full for now..." when paused; joining an existing room still works. Public `GET /status` lets the home page show the notice and disable "Create a room".
- **Tests:** `npm test` (30 unit tests) and `node test-gate.mjs` (admin protection, pause at 80%, existing rooms unaffected, owner raise/pause/resume).
- **Icon:** purple tile with a gold-ended paper chit and "4" (`landing/favicon.svg`, `game/frontend/public/favicon.svg`) - first version, replaceable.
- **Still to do before real public launch:** set LiveKit billing so it cannot auto-upgrade (check in LiveKit dashboard), and confirm usage numbers against the dashboard after the first real games.

---

## RULES CHANGE (owner, 2026-11-28) - supersedes the Phase 0 Round 2 "Sipahi guesses" rules above
The owner confirmed the version they grew up with: the **Mantri** does the guessing (Variant A in Phase 0 notes). The Phase 0 research choice (Sipahi guesses) is therefore REPLACED. Current rules:

1. 4 players, roles dealt randomly each round by the server (hidden roles never sent to other clients).
2. **Raja** reveals (taps Reveal; **auto-reveals after 8s**). The Raja then "calls" the Mantri.
3. **Mantri** reveals (taps Reveal; **auto-reveals after 10s**).
4. **Interrogation: 90 seconds.** The Mantri questions the two still-hidden players (Sipahi and Chor, over video) and may pick the Chor at any time. If time runs out: **10-second grace**, then the server picks one of the two at random.
5. Scoring: **Raja 1000 always.** **Mantri 800 base, +300 for a correct judgement, -300 for a wrong one** (so 1100 or 500). Correct: **Sipahi 500, Chor 0.** Wrong (Chor escaped, Sipahi blamed): **Sipahi 0, Chor 500.**
6. Rounds 5/10/20 (host picks), scoreboard ~8s then auto-next, tie after the last round -> sudden-death rounds, disconnect handling - all unchanged.

Owner answers that fixed the numbers: Mantri +300/-300 (recommended option); Sipahi/Chor same as before; interrogation timing 90s + 10s grace (owner typed this).
Note: landing page copy (`landing/index.html`) says a right guess means "the Mantri keeps all 800 points" - slightly different from +300/-300; left as-is for the owner to decide.

**Rules change confirmed working live (owner-tested 2026-11-28).** Phases 0-3 and 5 are done; remaining before public launch: owner sets ADMIN_KEY + checks LiveKit billing, 4-friend beta, then flip PLAY_NOW_ENABLED.

**Added (2026-11-28):** host-only "Play again" after a finished match (same 4 players, scores reset; not offered after an early end), and a "How to play" rules panel on the home page and in-game ("Rules" button). Video now auto-leaves 60s after match end (was 20s) so players have time to press Play again.

---

## Roadmap expansion (owner request, 2026-11-28) - Stages A, B, C
Requested: sign-up / sign-in or play as guest; profile + past games + scores saved per game; sign-in with Facebook, Gmail, Instagram; overall leaderboard with ranks; motion graphics for every action; live chat for everyone (guest or signed-in, playing or not); random match for solo players.

**Flags raised and how they were resolved**
- Reverses the Phase 0/2 "no accounts, display name only" decision -> accounts are now wanted. Needs a database + privacy policy + terms before collecting data (to do in Stage B).
- Reverses the "private rooms only" decision for ONE feature: random matching with strangers (video). Mitigation chosen below.
- **Instagram sign-in is not possible** (Instagram removed consumer login in 2024; remaining API is business-only). Not building it.
- Facebook sign-in works for the public only after Meta app review (listed testers only until then).

| Question | Decision |
|---|---|
| Sign-in providers | **Google + Facebook** (Instagram impossible). Owner must create a Google Cloud OAuth app and a Meta developer app (guided). |
| Random matching with strangers | **Signed-in users only**, with a Report button, instant leave, and an 18+ confirmation before matching. Guests can only play in private rooms. |
| Live chat | **Everyone incl. guests, playing or not**, with safeguards: profanity filter, rate limit, Report button, mute/ban from the admin page. |
| Build order | **A: motion graphics first** (no outside accounts needed) -> B: accounts, profile, history, leaderboard -> C: random match + chat. |

Leaderboard integrity (to decide in Stage B): count only completed 4-human matches; consider counting only matches with 4 signed-in players to limit collusion.

### Stage A built (2026-11-28): motion graphics
CSS-only (no animation library): chit deal-in at round start; 3D chit flip on every reveal; big phase announcements (Round N, Interrogation!, Time up!, Chor caught/escaped, Match over); timer ring that turns red + pulses in the last 10s; scores count up with a bump and a floating +points; picked/accused tile pulses; screen shake on a wrong judgement; confetti for a caught Chor and a won match; fade/slide entrances for prompts, pause banner and lobby players; attention pulse on the reveal button. All disabled for users with "reduce motion" on. Server now sends timerTotalMs (36 unit tests).

---

## Stage B decisions + build (2026-11-28)
| Question | Decision |
|---|---|
| Leaderboard ranking | **Total points, all time** (rank 1 = most points) |
| Which matches count | **Finished matches for signed-in players** (guests in the same match are not saved; matches that end early do not count) |
| Profile | **Editable display name + photo from Google/Facebook**, stats (matches, wins, points, rank) and own match history. Email never shown. |

**Architecture:** Supabase (free) holds sign-in (Google, Facebook), profiles, matches and the leaderboard (`game/supabase/schema.sql`, run once in the SQL editor, row-level-security on). The website signs in with Supabase directly; the game server verifies the Supabase access token when a player creates/joins a room (signed-in players always use their profile name; one account cannot hold two seats in a room) and saves finished matches with the service-role key (Render env vars `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`; never in the repo). Without those env vars everyone is a guest and nothing changes. Server split into `server.ts` (startServer) + `index.ts`; tests: `node test-accounts.mjs` uses a fake account service.
- Account deletion: `delete_my_account()` removes profile + login; past matches show "Deleted player".
