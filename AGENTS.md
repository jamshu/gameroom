# Gamerooms — project notes for agents

SvelteKit + Cloudflare Workers/Durable Objects game rooms. Most games are 2D and
turn-based/race; game logic lives in `src/lib/shared/*.js` (isomorphic, with a
`*-check.js` runnable test each), rooms/networking in `src/lib/do/` + `stores/room.js`.

## Solo & kid games

Solo games are local-only pages under `src/routes/solo/<id>` (no room, work offline),
listed in `SOLO_GAMES` in `src/lib/games.js` (`kids: true` → home "Kids corner").
The four kid games (memory, colorsort, pattern, tictactoe) share one rules file,
`src/lib/shared/kids.js` + `kids-check.js`, and global `.kid-*` styles in `app.css`.
Cover art is CSS-only (`GameCover.svelte`, colours in `COVERS`).
Room modes: memory/tictactoe take turns; colorsort/pattern are races from a shared
seed (`KidRaceBoard.svelte`). All four post through `server/kids-route.js`.
Balloon Pop / Star Catcher (`/solo/balloons`, `/solo/stars`) are canvas games
(`BalloonPop`/`StarCatcher.svelte`; rules in `shared/arcade.js` + check, rAF loop in
`lib/canvasloop.js`) and also room races via KidRaceBoard (balloons first-to like
colorsort, stars best-of like pattern).
Pinball (`Pinball.svelte`, physics in `shared/pinball.js` + check) is solo and a
best-of room race on the same KidRaceBoard plumbing.
Brick Breaker (`BrickBreaker.svelte`, physics in `shared/bricks.js` + check) is a kid
solo game and a best-of race the same way (seeded capsule drops). Levels are
ASCII maps in `LEVELS` (1-3 hits, `#` steel, `B` bomb); power-ups in `TIMED` + `apply`.
