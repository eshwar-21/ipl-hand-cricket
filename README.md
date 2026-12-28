# IPL Hand Cricket Tournament Simulator

A responsive, real-time multiplayer **IPL Hand Cricket Tournament Simulator** built with pure HTML, CSS, JavaScript, HTML5 Canvas, and Web Audio API — zero build step required and ready to install as a PWA or wrap as an Android APK.

## Features
- **Room Lobby & Exclusive Team Locking:** Create/join rooms with a 5-character code, **QR Code Invite & In-App Camera Scanner**, and pick from all 10 IPL franchises (`CSK`, `MI`, `RCB`, `KKR`, `SRH`, `RR`, `DC`, `PBKS`, `LSG`, `GT`).
- **Host Settings & AI Bots:** Configure overs (`1, 2, 3, 5, Unlimited`), wickets (`1, 2, 3, 5, 10`), shot clock (`5, 10, 15, 20s`), and fill empty slots with AI bots.
- **Hidden Simultaneous Reveal (`0–6`):** Batter and bowler choose privately; numbers reveal together once both lock in or the timer expires.
- **Tournament Engine & Spaced-Out Scheduler:**
  - `N = 2`: Direct Final
  - `N = 3`: Round-Robin → Top 2 Final
  - `N >= 4`: Circle-method interleaved league (no back-to-back matches whenever mathematically possible) → Top 4 IPL Playoffs (`Q1`, `Eliminator`, `Q2`, `Final`)
  - Net Run Rate (NRR) counts full allotted overs for all-out innings; tied knockouts trigger a Super Over.
- **Live Spectator Mode & Emoji Bar:** Resting teams watch every match live with floating animated emoji reactions (`🔥`, `😂`, `👏`, `😱`, `🏏`).
- **2D Top-Down Round Stadium Canvas:** Animated crowd in active teams' colors, mowing stripes, diving fielders, boundary rope flashes, parabolic 6 arcs with ground shadows & confetti bursts, and stump/bail shatter animations.

## Multiplayer Sync
- **Local Multi-Tab Sync (Default):** Works out of the box across tabs on the same device via `BroadcastChannel` + `localStorage`.
- **Online Multiplayer (Firebase RTDB):** Click **Cloud Sync Config** in the lobby and paste your free Firebase Realtime Database URL (or configure `FIREBASE_CONFIG.databaseURL` in `js/sync.js`).

## Live Play & Local Use
Open `index.html` directly in any browser or play the live GitHub Pages deployment. On Android Chrome, tap **Add to Home Screen / Install app** for a full-screen app experience.
