<script>
	import { onMount } from 'svelte';
	import Avatar from './Avatar.svelte';
	import { playDice, playCapture, playHome, playMove, playPass, isMuted, setMuted, arm } from '$lib/sound.js';
	import { createFullscreen, portal } from '$lib/fullscreen.svelte.js';
	import { createTheme, LUDO_THEMES } from '$lib/themes.svelte.js';
	// The SAME rule the server enforces, not a copy of it — see ludo-rules.js.
	import {
		LUDO_START_OFFSET as START_OFFSET,
		LUDO_SAFE as SAFE,
		ludoAbsCell,
		ludoBlockedCells,
		ludoLegalMoves
	} from '$lib/ludo-rules.js';
	import { hopPositions } from '$lib/games/ludo-hop.js';
	import ThemePicker from './ThemePicker.svelte';

	let { store, game, members, myUid } = $props();
	let error = $state('');
	let posting = $state(false);

	// Re-maps what red/green/yellow/blue look like; seat identity is the server's.
	const theme = createTheme({ key: 'gameroom:ludo-theme', themes: LUDO_THEMES });
	let showThemes = $state(false);

	let playArea = $state(null);
	const fs = createFullscreen(() => playArea);
	let rolling = $state(false);
	let muted = $state(false);
	// 3D die. The VALUE is the server's — it arrives in the pushed state, never
	// from this component. cubeRX/cubeRY drive the cube's orientation; baseX/baseY
	// accumulate whole spins so each throw tumbles forward before settling.
	let shownValue = $state(1);
	let cubeRX = $state(-24);
	let cubeRY = $state(18);
	let baseX = 0;
	let baseY = 0;
	// The throw is airborne until the result lands, and never for less than this —
	// otherwise a fast response makes the die snap and there's no throw to see.
	const MIN_SPIN_MS = 480;
	let rollStartedAt = 0;
	let settleTimer = null;
	// Plain mirror of `rolling`: the settle effect writes it, so it must not also
	// READ the rune, or the effect re-runs on its own write.
	let airborne = false;
	// Separate from `rolling` on purpose. `rolling` is "a die is in the air",
	// which is true on EVERY client while someone throws; this is "*I* have a
	// roll outstanding", which is what may block my tap. Gating input on the
	// former would eat the first tap of anyone whose turn began during the
	// previous player's animation.
	let myRoll = $state(false);
	function setAirborne(v) {
		airborne = v;
		rolling = v;
		if (!v) myRoll = false;
	}

	/* An unresolved write — the POST never came back, so we do NOT know whether it
	   applied. It usually did: the reported bug was a player tapping a token,
	   seeing nothing move, tapping again, while everyone ELSE watched the token
	   move on the first tap.

	   Releasing the control here is what turned one lost response into a burst.
	   `posting`/`myRoll` used to clear in the `finally`, which re-enabled the
	   token against a board still showing the old position — so the natural
	   response (tap again) queued another write, and each one also forced an
	   immediate re-poll. Instead we HOLD the control and wait for authoritative
	   state, which the store is already fetching. `pendingWrite` is cleared by the
	   version effect below, the same one that clears `error`.

	   The timer is the floor under that: if no state arrives at all we must not
	   strand the board, so the lock lifts and the warning finally shows. */
	const RECONCILE_MS = 6000;
	// Plain for the logic, rune for the UI — releasePending() runs inside the
	// version effect below, so it must not READ any state that effect writes.
	// Same split as airborne/rolling above.
	let pendingWrite = false;
	let syncing = $state(false);
	let reconcileTimer = null;
	function holdForReconcile() {
		pendingWrite = true;
		syncing = true;
		clearTimeout(reconcileTimer);
		reconcileTimer = setTimeout(() => {
			reconcileTimer = null;
			releasePending('Connection lost — that may not have gone through.');
		}, RECONCILE_MS);
	}
	function releasePending(msg = '') {
		clearTimeout(reconcileTimer);
		reconcileTimer = null;
		if (!pendingWrite) return;
		pendingWrite = false;
		syncing = false;
		posting = false;
		setAirborne(false);
		if (msg) error = msg;
	}

	const nameOf = $derived((uid) => members.find((m) => m.uid === Number(uid))?.name || `#${uid}`);
	const currentUid = $derived(game.players[game.turnIdx]);
	const isMine = $derived(currentUid === myUid);
	const myTurn = $derived(isMine && !game.result && !posting);
	const myColor = $derived(game.colors?.[myUid]);

	/* ---- board geometry (15×15 grid) ------------------------------------
	   pos encoding matches the server: -1 yard, 0..50 shared ring (relative to
	   the player's start), 51..55 home lane, 56 = home/finished. */
	const N = 15;
	// The 52 shared ring cells as [row, col]; index 0 = red start, 13 = green,
	// 26 = yellow, 39 = blue (matches START_OFFSET). Purely presentational — where
	// a ring index sits on screen — so unlike the offsets and the safe set it has
	// no server counterpart and stays here.
	const TRACK = [
		[6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
		[5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
		[0, 7], [0, 8],
		[1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
		[6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
		[7, 14], [8, 14],
		[8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
		[9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
		[14, 7], [14, 6],
		[13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
		[8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
		[7, 0], [6, 0]
	];
	const START_COLOR = { 0: 'red', 13: 'green', 26: 'yellow', 39: 'blue' };
	const HOME_LANES = {
		red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
		green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
		yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
		blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]]
	};
	// yard token slots (centres in grid units) + finished-token centre per colour
	const YARD_SPOTS = {
		red: [[1.6, 1.6], [1.6, 3.9], [3.9, 1.6], [3.9, 3.9]],
		green: [[1.6, 10.6], [1.6, 12.9], [3.9, 10.6], [3.9, 12.9]],
		yellow: [[10.6, 10.6], [10.6, 12.9], [12.9, 10.6], [12.9, 12.9]],
		blue: [[10.6, 1.6], [10.6, 3.9], [12.9, 1.6], [12.9, 3.9]]
	};
	const CENTER_SPOT = { red: [7.5, 6.75], green: [6.75, 7.5], yellow: [7.5, 8.25], blue: [8.25, 7.5] };

	function yardColorAt(r, c) {
		if (r < 6 && c < 6) return 'red';
		if (r < 6 && c > 8) return 'green';
		if (r > 8 && c < 6) return 'blue';
		if (r > 8 && c > 8) return 'yellow';
		return null;
	}
	function centerColorAt(r, c) {
		const rr = r - 7, cc = c - 7;
		if (rr === 0 && cc === 0) return null; // dead centre
		if (Math.abs(rr) >= Math.abs(cc)) return rr < 0 ? 'green' : 'blue';
		return cc < 0 ? 'red' : 'yellow';
	}

	// per-cell meta, computed once (constant board)
	const cellMeta = new Map();
	TRACK.forEach(([r, c], i) => cellMeta.set(r * N + c, { kind: 'track', safe: SAFE.has(i), color: START_COLOR[i] || null }));
	for (const [color, cells] of Object.entries(HOME_LANES)) cells.forEach(([r, c]) => cellMeta.set(r * N + c, { kind: 'home', color }));
	function metaAt(r, c) {
		const m = cellMeta.get(r * N + c);
		if (m) return m;
		const y = yardColorAt(r, c);
		if (y) return { kind: 'yard', color: y };
		if (r >= 6 && r <= 8 && c >= 6 && c <= 8) return { kind: 'center', color: centerColorAt(r, c) };
		return { kind: 'gap', color: null };
	}
	const cells = Array.from({ length: N * N }, (_, k) => {
		const r = Math.floor(k / N), c = k % N;
		return { r, c, ...metaAt(r, c) };
	});

	// centre [row,col] in grid units for a colour's token index at an arbitrary pos.
	// Split out from tokenCentre so the hop animation can walk intermediate cells.
	function centreForPos(color, i, pos) {
		if (pos === -1) return YARD_SPOTS[color][i];
		if (pos <= 50) { const [r, c] = TRACK[(START_OFFSET[color] + pos) % 52]; return [r + 0.5, c + 0.5]; }
		if (pos <= 55) { const [r, c] = HOME_LANES[color][pos - 51]; return [r + 0.5, c + 0.5]; }
		return CENTER_SPOT[color]; // finished
	}
	// token → centre [row,col] in grid units for its current pos
	function tokenCentre(uid, i) {
		return centreForPos(game.colors[uid], i, game.tokens[uid][i]);
	}
	const pct = (v) => `${(v / N) * 100}%`;

	// Which of MY tokens can move with the pending dice. Runs the SERVER'S rule,
	// imported — this used to be a hand-copy, and the auto-play effect below acts
	// on it, so any drift would have posted moves the server rejects.
	const legalTokens = (uid, dice) => ludoLegalMoves(game, uid, dice).map((m) => m.token);
	const movable = $derived(myTurn && game.rolled && game.dice != null ? new Set(legalTokens(myUid, game.dice)) : new Set());

	/* Nudge co-located tokens off the cell centre. Without this they render exactly
	   on top of one another, which was survivable when a stack meant nothing and is
	   not now that two tokens are a wall: an opponent would watch moves be refused
	   with nothing on the board explaining why. */
	const STACK_R = 0.17; // grid units
	function fanOffset(idx, n) {
		if (n < 2) return [0, 0];
		const a = (2 * Math.PI * idx) / n - Math.PI / 2;
		return [Math.sin(a) * STACK_R, Math.cos(a) * STACK_R];
	}

	// flatten all tokens for rendering, keyed stably
	const tokens = $derived.by(() => {
		const flat = game.players.flatMap((uid) =>
			game.tokens[uid].map((_, i) => {
				const [cr, cc] = tokenCentre(uid, i);
				return { key: `${uid}-${i}`, uid, i, pos: game.tokens[uid][i], color: game.colors[uid], cr, cc };
			})
		);
		// Grouped by rendered cell across ALL players, not per colour: a safe cell
		// can hold one red and one yellow at once and both must stay visible.
		const groups = new Map();
		for (const t of flat) {
			const k = `${t.cr.toFixed(2)},${t.cc.toFixed(2)}`;
			if (!groups.has(k)) groups.set(k, []);
			groups.get(k).push(t);
		}
		const out = [];
		for (const g of groups.values()) {
			// A wall is 2+ from ONE player, and only on the shared ring — four
			// finished tokens sharing the home triangle are not a blockade, and
			// yard slots are distinct per index so they never group at all.
			const perUid = new Map();
			for (const t of g) {
				if (t.pos < 0 || t.pos > 50) continue;
				perUid.set(t.uid, (perUid.get(t.uid) || 0) + 1);
			}
			const block = [...perUid.values()].some((n) => n >= 2);
			g.forEach((t, idx) => {
				const [dr, dc] = fanOffset(idx, g.length);
				out.push({ ...t, cr: t.cr + dr, cc: t.cc + dc, block });
			});
		}
		return out;
	});

	/* ---- cell-by-cell token hop (LudoKing feel) --------------------------------
	   The token's resting top/left stays owned by Svelte (final, fanned centre); we
	   only paint a transform OFFSET that walks it back to where it started and hops
	   it forward one cell at a time, with a little arc per cell. The CSS top/left
	   transition is suppressed while hopping so the two don't fight. Runs in a plain
	   $effect off `tokens`, so spectators watch the same walk. */
	let boardEl = $state(null);
	let reduceMotion = false;
	$effect(() => {
		reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	});
	const prevPos = new Map(); // key -> last pos seen
	const hopAnim = new Map(); // el -> running WAAPI Animation

	function cancelHop(el) {
		const a = hopAnim.get(el);
		if (a) a.cancel();
		hopAnim.delete(el);
	}
	function finishHop(el) {
		el.classList.remove('token--hopping');
		el.style.zIndex = '';
		hopAnim.delete(el);
	}

	// Discrete jumps: each cell is its own hop (HOP_MS) then a short settle
	// (DWELL_MS) where the token rests square on the cell — jump, land, jump.
	const FWD_HOP_MS = 200, FWD_DWELL_MS = 55, BACK_HOP_MS = 300;
	const hopMs = (backward) => (backward ? BACK_HOP_MS : FWD_HOP_MS);
	const dwellMs = (backward) => (backward ? 0 : FWD_DWELL_MS);
	/** Total animation time for a move — used to hold a capture until the mover lands. */
	function hopDuration(oldPos, newPos) {
		const segs = hopPositions(oldPos, newPos).length;
		const backward = newPos < oldPos;
		return segs * (hopMs(backward) + dwellMs(backward));
	}

	function hopToken(el, t, oldPos, holdMs = 0) {
		const color = t.color;
		// waypoint centres in grid units: start, then each visited cell
		const pts = [centreForPos(color, t.i, oldPos)];
		for (const p of hopPositions(oldPos, t.pos)) pts.push(centreForPos(color, t.i, p));
		pts[pts.length - 1] = [t.cr, t.cc]; // land on the fanned resting centre
		const segs = pts.length - 1;
		if (segs < 1) return;
		const backward = t.pos < oldPos;
		const HOP_MS = hopMs(backward);
		const DWELL_MS = dwellMs(backward);
		const segMs = HOP_MS + DWELL_MS;
		const hop = backward ? 0.34 : 0.32; // arc height, in cells
		const rect = boardEl.getBoundingClientRect();
		const W = rect.width, H = rect.height, cellPx = H / N;
		const [fr, fc] = [t.cr, t.cc]; // final centre — the transform origin
		const total = segs * segMs;

		// The transform is a WAAPI animation, NOT inline style: the token's
		// top/left/--tc ride a reactive `style=` attribute, and any state update
		// mid-hop (chat, voice, another player) makes Svelte rewrite that whole
		// attribute — which would wipe an inline transform and snap the token
		// straight to the destination. A WAAPI animation composites on top of the
		// style attribute and survives those rewrites.
		const transformAt = (elapsed) => {
			const seg = Math.min(segs - 1, Math.floor(elapsed / segMs));
			const local = elapsed - seg * segMs;
			const hp = Math.min(1, local / HOP_MS);
			const e = hp < 0.5 ? 2 * hp * hp : 1 - (-2 * hp + 2) ** 2 / 2; // ease in-out
			const [r0, c0] = pts[seg];
			const [r1, c1] = pts[seg + 1];
			const cr = r0 + (r1 - r0) * e;
			const cc = c0 + (c1 - c0) * e;
			const lift = Math.sin(Math.PI * hp); // 0 at cell centres, 1 mid-air
			const dx = ((cc - fc) / N) * W;
			const dy = ((cr - fr) / N) * H - lift * hop * cellPx;
			// squash flat on launch/landing, stretch tall at the apex — cartoon boing;
			// relax back to round across the settle so the last cell doesn't stay flat
			const landF = 1 - lift;
			let sx = 1 - 0.16 * landF + 0.06 * lift;
			let sy = 1 + 0.18 * lift - 0.14 * landF;
			if (DWELL_MS > 0 && local > HOP_MS) {
				const d = Math.min(1, (local - HOP_MS) / DWELL_MS);
				sx += (1 - sx) * d;
				sy += (1 - sy) * d;
			}
			return `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px)) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
		};
		// sample the motion into keyframes (~16ms apart)
		const frames = [];
		for (let tms = 0; tms <= total; tms += 16) {
			frames.push({ transform: transformAt(tms), offset: tms / total });
		}
		frames.push({ transform: 'translate(-50%, -50%) scale(1, 1)', offset: 1 });

		cancelHop(el);
		el.classList.add('token--hopping');
		el.style.zIndex = '6';
		// holdMs delays a captured token's knock-home until the mover has landed;
		// fill:'backwards' pins it on its old cell (transformAt(0)) during the wait
		const anim = el.animate(frames, {
			duration: total,
			delay: holdMs,
			easing: 'linear',
			fill: holdMs > 0 ? 'backwards' : 'none'
		});
		hopAnim.set(el, anim);
		anim.onfinish = () => finishHop(el);
		anim.oncancel = () => {};
	}

	$effect(() => {
		const list = tokens; // re-run whenever any token position changes
		if (!boardEl) {
			for (const t of list) prevPos.set(t.key, t.pos);
			return;
		}
		// First collect who moved, and how long the advancing token takes: a captured
		// token (sent back to its yard) must wait for the mover to LAND before it
		// gets knocked home, not fly off the instant the state changes.
		const moves = [];
		let moverMs = 0;
		for (const t of list) {
			const had = prevPos.has(t.key);
			const oldPos = prevPos.get(t.key);
			prevPos.set(t.key, t.pos);
			if (!had || oldPos === t.pos || reduceMotion) continue;
			const el = boardEl.querySelector(`[data-key="${t.key}"]`);
			if (!el) continue;
			const forward = t.pos > oldPos && oldPos >= 0;
			moves.push({ el, t, oldPos, forward });
			if (forward) moverMs = Math.max(moverMs, hopDuration(oldPos, t.pos));
		}
		for (const m of moves) {
			// capture = a token thrown back toward the yard; hold it until the mover lands
			const hold = m.t.pos < m.oldPos ? moverMs : 0;
			hopToken(m.el, m.t, m.oldPos, hold);
		}
	});

	onMount(() => {
		muted = isMuted();
		arm();
		// neither a die in the air nor a pending write may outlive the board
		return () => {
			clearTimeout(settleTimer);
			clearTimeout(reconcileTimer);
		};
	});
	function toggleMute() {
		muted = !muted;
		setMuted(muted);
	}

	// Cube rotation (deg) that brings each face to the front. TILT keeps a little
	// 3D angle even when settled so the die never looks flat.
	const ORIENT = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
	const TILT_X = -18;
	const TILT_Y = 14;
	const canRoll = $derived(myTurn && !game.rolled && !myRoll && !game.result);

	function showValue(value, spins) {
		const [rx, ry] = ORIENT[value] || ORIENT[1];
		baseX += spins * 360;
		baseY += spins * 360;
		shownValue = value;
		cubeRX = baseX + rx + TILT_X;
		cubeRY = baseY + ry + TILT_Y;
	}

	function keyRoll(e) {
		if (e.key !== 'Enter' && e.key !== ' ') return;
		e.preventDefault();
		roll();
	}

	/**
	 * Throw the die. We don't know the number yet and must not guess one: the
	 * cube goes airborne now, and the settle happens in the state effect below
	 * when the server's value arrives. That effect runs for everyone at the
	 * table, so the roller and the spectators watch the same throw.
	 */
	async function roll() {
		if (!canRoll) return;
		error = '';
		myRoll = true;
		setAirborne(true);
		rollStartedAt = Date.now();
		try {
			await store.post('ludo/roll');
		} catch (e) {
			if (e?.offline) {
				// May well have landed. Keep the die in the air and stay quiet until
				// state answers — re-arming the tap here is what caused the burst.
				holdForReconcile();
			} else {
				// A real answer (409 "already rolled", 403 "not your turn"): terminal,
				// so say it and put the die down.
				error = e.message;
				setAirborne(false);
			}
		}
	}

	/**
	 * The server's number arrived: finish the throw on it.
	 *
	 * For the roller the die is already in the air, so we only honour whatever is
	 * left of MIN_SPIN_MS. A spectator's throw starts here instead — they never
	 * tapped anything, and before this they saw no die movement at all.
	 */
	function land(die) {
		clearTimeout(settleTimer);
		if (!airborne) {
			setAirborne(true);
			rollStartedAt = Date.now();
		}
		const wait = Math.max(0, MIN_SPIN_MS - (Date.now() - rollStartedAt));
		settleTimer = setTimeout(() => {
			settleTimer = null;
			showValue(die, 2);
			setAirborne(false);
		}, wait);
	}

	async function move(i) {
		if (!myTurn || !game.rolled || posting || !movable.has(i)) return;
		error = '';
		posting = true;
		try {
			await store.post('ludo/move', { token: i });
			posting = false;
		} catch (e) {
			if (e?.offline) {
				// Hold the token — see holdForReconcile. Note `posting` stays TRUE,
				// which is what keeps the button disabled; clearing it in a `finally`
				// is the bug this whole change is about.
				holdForReconcile();
			} else {
				error = e.message;
				posting = false;
			}
		}
	}

	// auto-play the only legal move so a forced move needs no extra tap — once
	// per state version so it never loops on itself. The move() call is deferred
	// off the effect (a plain timer): move() writes state via store.post, which
	// must never run synchronously inside an effect (same rule as the thief deal).
	//
	// It waits out the rest of the throw, too. The die is still in the air when
	// this state arrives, and a token that jumps before the number lands shows the
	// consequence ahead of its cause.
	let autoV = -1;
	$effect(() => {
		if (myTurn && game.rolled && game.dice != null && game.v !== autoV) {
			const lt = legalTokens(myUid, game.dice);
			if (lt.length === 1) {
				autoV = game.v;
				const only = lt[0];
				setTimeout(() => move(only), Math.max(0, MIN_SPIN_MS - (Date.now() - rollStartedAt)));
			}
		}
	});

	// state-driven die — same shape as the sound effect below, and for the same
	// reason: the throw has to play for every player, not just whoever tapped.
	//
	// Gate on lastEvent.kind, NOT on game.dice: advanceLudoTurn nulls game.dice,
	// and lastEvent carries `die` on move/capture/home too — keying on either of
	// those would re-tumble the cube every time a token walks.
	let landedV = null;
	let landReady = false;
	$effect(() => {
		const v = game.v;
		const ev = game.lastEvent;
		const ready = landReady;
		landReady = true;
		if (v === landedV) return;
		landedV = v;
		if (!ev || (ev.kind !== 'roll' && ev.kind !== 'pass')) return;
		// a pass clears game.dice on its way out, so lastEvent.die is the reliable one
		const die = ev.die ?? game.dice;
		if (!(die >= 1 && die <= 6)) {
			// shouldn't happen — but a die left airborne would never come down
			if (airborne) {
				clearTimeout(settleTimer);
				setAirborne(false);
			}
			return;
		}
		if (ready) land(die);
		else showValue(die, 0); // joining mid-turn: sit on the pending value, no throw
	});

	// state-driven sound — fires on real state changes (poll OR push), not the
	// click, so spectators hear it too. Plain lets so the effect doesn't depend
	// on what it writes; soundReady skips the first (arrival) run.
	let soundedV = null;
	let soundReady = false;
	$effect(() => {
		const v = game.v;
		const ev = game.lastEvent;
		if (ev && v !== soundedV) {
			soundedV = v;
			if (soundReady) {
				if (ev.kind === 'roll') playDice();
				else if (ev.kind === 'capture') playCapture();
				else if (ev.kind === 'home') playHome();
				else if (ev.kind === 'move') playMove();
				else if (ev.kind === 'pass') playPass();
			}
		}
		soundReady = true;
	});

	// Authoritative state moved on, so whatever a failed post complained about is
	// now answered. Matters most for a dropped connection: api() can't tell whether
	// the server got the move, so it warns — and if it did land, that warning would
	// otherwise sit over an already-correct board until the next action.
	//
	// This is also what ends an unresolved write: the board it was waiting for has
	// arrived, so the lock lifts silently and the player never learns anything went
	// wrong. Releasing WITHOUT a message is the whole point — the usual outcome of
	// a lost response here is that the write landed anyway.
	let clearedAtV = null;
	$effect(() => {
		const v = game.v;
		if (v !== clearedAtV) {
			clearedAtV = v;
			error = '';
			releasePending();
		}
	});

	// pip layout per die face (3×3 grid slots that are filled)
	const PIPS = {
		1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]
	};
	// Explain a passed turn — otherwise a non-6 (which can't leave the yard) just
	// silently flips to the next player and feels like the game is stuck.
	const lastRoll = $derived.by(() => {
		const ev = game.lastEvent;
		if (!ev || ev.kind !== 'pass') return '';
		const who = Number(ev.uid) === myUid ? 'You' : nameOf(ev.uid);
		return ev.reason === 'three-sixes'
			? `${who} rolled three 6s — turn forfeited`
			: `${who} rolled ${ev.die} — no legal move, turn passes`;
	});

	const cssColor = (c) => `var(--ludo-${c})`;
	const winnerName = $derived(game.result ? nameOf(game.result) : null);
</script>

<div class="card ld-card" style={theme.style}>
	<div class="ld-head">
		<h2 class="section-title" style="margin:0;">🎲 Ludo</h2>
		<div class="ld-actions">
		<button
			class="sound-btn"
			onclick={() => (showThemes = !showThemes)}
			aria-expanded={showThemes}
			aria-label="Board colours"
			title="Board colours"
		>
			🎨
		</button>
		<button class="sound-btn" onclick={toggleMute} aria-label={muted ? 'Turn sound on' : 'Turn sound off'}>
			{muted ? '🔇' : '🔊'}
		</button>
		</div>
	</div>

	{#if showThemes}
		<ThemePicker
			groups={[
				{
					label: 'Colours',
					selected: theme.id,
					onselect: (id) => theme.set(id),
					options: LUDO_THEMES.map((t) => ({
						id: t.id,
						label: t.label,
						swatch: { colors: [t.colors.red, t.colors.green, t.colors.yellow, t.colors.blue] }
					}))
				}
			]}
		/>
	{/if}

	<!-- players + turn indicator. A snippet so it can render EITHER here or inside
	     .play-area, never both — `portal` moves .play-area to <body> in fullscreen,
	     and a second copy would stay reachable by keyboard behind the overlay. -->
	{#snippet playerStrip()}
		<div class="players">
			{#each game.players as uid (uid)}
				<div class="pl" class:pl--now={uid === currentUid && !game.result} style="--pc:{cssColor(game.colors[uid])}">
					<Avatar uid={Number(uid)} name={nameOf(uid)} size={30} ring={uid === game.result ? 'gold' : uid === currentUid && !game.result ? 'accent' : 'none'} glow={uid === game.result || (uid === currentUid && !game.result)} />
					<span class="pl-text">
						<span class="pl-name">{nameOf(uid)}{Number(uid) === myUid ? ' (you)' : ''}</span>
						<span class="pl-sub">{uid === game.result ? 'Winner' : uid === currentUid && !game.result ? 'Playing' : 'Waiting'}</span>
					</span>
					<span class="pl-dot"></span>
				</div>
			{/each}
		</div>
	{/snippet}

	{#snippet errorLine()}
		{#if error}<p class="error-text">{error}</p>{/if}
	{/snippet}

	{#if !fs.isFs}
		{@render playerStrip()}
		{@render errorLine()}
	{/if}

	<!-- theme vars repeated here on purpose: `portal` moves this node to <body> in
	     fullscreen, so anything inherited from the card above is lost -->
	<div
		class="play-area"
		class:play-area--fs={fs.isFs}
		style={theme.style}
		bind:this={playArea}
		use:portal={fs.isFs}
	>
	{#if fs.isFs}
		{@render playerStrip()}
		{@render errorLine()}
	{/if}
	<div class="board-wrap">
		<div class="board" bind:this={boardEl}>
			{#each cells as cell (cell.r * N + cell.c)}
				<div
					class="cell cell--{cell.kind}"
					class:cell--safe={cell.safe}
					style={cell.color ? `--cc:${cssColor(cell.color)}` : undefined}
				>
					{#if cell.safe}<span class="star">★</span>{/if}
				</div>
			{/each}

			<!-- tokens overlay -->
			{#each tokens as tk (tk.key)}
				<button
					class="token"
					class:token--movable={movable.has(tk.i) && tk.uid === myUid}
					class:token--mine={tk.uid === myUid}
					class:token--block={tk.block}
					data-key={tk.key}
					style="top:{pct(tk.cr)}; left:{pct(tk.cc)}; --tc:{cssColor(tk.color)}"
					disabled={!(movable.has(tk.i) && tk.uid === myUid)}
					onclick={() => move(tk.i)}
					aria-label="{tk.color} token {tk.i + 1}{tk.block ? ' — part of a block' : ''}"
				></button>
			{/each}
		</div>
	</div>

	<!-- dice + status -->
	<div class="controls">
		<div class="dice-wrap">
			<span class="dice-shadow" class:dice-shadow--rolling={rolling}></span>
			<div
				class="dice3d"
				class:dice3d--live={canRoll}
				class:dice3d--rolling={rolling}
				data-value={shownValue}
				role="button"
				tabindex="0"
				aria-label="Roll the die"
				aria-disabled={!canRoll}
				onclick={roll}
				onkeydown={keyRoll}
			>
				<div class="cube" style="transform: rotateX({cubeRX}deg) rotateY({cubeRY}deg);">
					{#each [1, 2, 3, 4, 5, 6] as f (f)}
						<div class="face face--{f}">
							<span class="fpips">
								{#each Array(9) as _, s (s)}
									<span class="pip" class:pip--on={PIPS[f]?.includes(s)}></span>
								{/each}
							</span>
						</div>
					{/each}
				</div>
			</div>
		</div>

		<div class="status">
			{#if syncing}
				<!-- Deliberately not an error. The write probably landed; we're waiting
				     for the board that proves it, and it almost always arrives. -->
				<span class="syncing"><span class="syncing-dot"></span>Syncing…</span>
			{:else if game.result}
				<strong class="win">🏆 {winnerName} wins!</strong>
			{:else if myTurn && !game.rolled}
				<span>Your turn — tap the die to roll.</span>
			{:else if myTurn && game.rolled}
				<span>You rolled <strong>{game.dice}</strong> — tap a glowing token.</span>
			{:else}
				<span class="muted"><strong>{nameOf(currentUid)}</strong>'s turn…</span>
			{/if}
			{#if lastRoll && !game.result}<span class="roll-log">🎲 {lastRoll}</span>{/if}
			{#if myColor}<span class="you-are">You are <span class="swatch" style="background:{cssColor(myColor)}"></span><span class="you-color">{myColor}</span></span>{/if}
		</div>
	</div>

		<button
			class="btn btn--ghost btn--sm fs-btn"
			onclick={fs.toggle}
			title={fs.isFs ? 'Exit fullscreen (Esc)' : 'Fullscreen board'}
		>
			{fs.isFs ? '✕ Exit' : '⛶ Fullscreen'}
		</button>
	</div>
</div>

<style>
	/* native-app shell: the card goes nearly edge-to-edge on a phone so the board
	   gets the full width; capped on desktop so it never sprawls */
	.ld-card {
		padding: 14px 12px 16px;
		max-width: 620px;
		margin-inline: auto;
	}
	@media (min-width: 761px) {
		.ld-card { padding: 20px 22px 22px; }
	}
	.ld-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		margin-bottom: 12px;
		padding-inline: 4px;
	}
	.ld-actions {
		display: flex;
		gap: 8px;
	}
	.sound-btn {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 1px solid color-mix(in srgb, #fff 8%, var(--border));
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.07), inset 0 -3px 0 rgba(0, 0, 0, 0.22), var(--shadow-sm);
		font-size: 1.05rem;
		cursor: pointer;
		color: var(--text);
		touch-action: manipulation;
		transition: transform 0.12s ease, border-color 0.15s ease;
	}
	.sound-btn:hover { border-color: var(--accent); }
	.sound-btn:active { transform: scale(0.92); }
	.sound-btn[aria-expanded='true'] {
		border-color: var(--accent);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent), inset 0 -3px 0 rgba(0, 0, 0, 0.22);
	}

	/* players: native "seat" tiles — avatar, name, status line, colour pip */
	.players {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 8px;
		margin-bottom: 12px;
	}
	.pl {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 48px;
		padding: 7px 12px 7px 8px;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05), var(--shadow-sm);
		position: relative;
		overflow: hidden;
		transition: border-color 0.2s ease, box-shadow 0.2s ease;
	}
	/* colour stripe down the leading edge identifies the seat colour */
	.pl::before {
		content: '';
		position: absolute;
		inset: 0 auto 0 0;
		width: 4px;
		background: var(--pc);
		opacity: 0.85;
	}
	.pl--now {
		border-color: var(--pc);
		background: linear-gradient(180deg, color-mix(in srgb, var(--pc) 16%, var(--surface-2)), var(--surface));
		box-shadow: 0 0 0 1px var(--pc), 0 6px 18px -8px var(--pc);
	}
	.pl-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
		line-height: 1.15;
	}
	.pl-name {
		font-family: var(--font-display);
		font-weight: 600;
		font-size: 0.92rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.pl-sub {
		font-size: 0.72rem;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--text-faint);
	}
	.pl--now .pl-sub { color: color-mix(in srgb, var(--pc) 70%, #fff); }
	.pl-dot {
		flex: 0 0 auto;
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--pc) 35%, #fff), var(--pc) 70%);
		box-shadow: 0 0 8px -1px var(--pc);
	}

	.play-area {
		position: relative;
	}
	.board-wrap {
		/* raised by the room page while a game is on and chat is hidden. Tokens are
		   5.2% of the board, so this scales cleanly. */
		max-width: var(--board-cap, 480px);
		margin: 0 auto;
	}
	.fs-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 44px;
		margin: 12px auto 0;
		padding-inline: 18px;
		border-radius: 999px;
		touch-action: manipulation;
	}
	.fs-btn:active { transform: scale(0.95); }

	/* Fullscreen overlay (CSS-driven; the shared module gates the native API to
	   desktop). The board AND the dice/controls live inside so Ludo stays fully
	   playable in fullscreen. `svh` keeps it clear of the mobile browser chrome. */
	.play-area--fs {
		position: fixed;
		inset: 0 0 auto 0;
		height: 100svh;
		z-index: 100;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 10px;
		overflow: auto;
		background: var(--bg);
		padding: calc(6px + env(safe-area-inset-top)) calc(6px + env(safe-area-inset-right))
			calc(6px + env(safe-area-inset-bottom)) calc(6px + env(safe-area-inset-left));
	}
	.play-area--fs .board-wrap {
		width: 100%;
		/* reserve room for the player strip above the board, and the dice/controls
		   row + exit button below it. On a phone the board is width-bound (393px vs
		   ~650px of height budget) so this rarely binds. */
		max-width: min(100%, calc(100svh - 205px));
		margin: 0;
	}
	/* in flow as the first child, so it sits above the board exactly as it does in
	   the card. Centred and margin-free — the card's 14px bottom margin would fight
	   the overlay's own gap. */
	.play-area--fs .players {
		margin: 0;
		justify-content: center;
		flex: 0 0 auto;
	}
	/* drop the board's inner padding/border/shadow in fullscreen so the 15×15 grid
	   (and its tokens, sized as a % of the board) fill the wrap edge-to-edge */
	.play-area--fs .board {
		padding: 0;
		border: none;
		box-shadow: none;
	}
	/* the tray chrome would eat the overlay's tight height budget — keep the
	   die's felt pad, drop the panel */
	.play-area--fs .controls {
		margin-top: 0;
		padding: 0;
		border: none;
		background: none;
		box-shadow: none;
	}
	.play-area--fs .fs-btn {
		margin: 0;
	}
	/* Landscape: the long screen side is now horizontal, so size the square board to
	   the SHORT side (height) and put the dice/controls + exit in a column beside it.
	   The board grows far larger than portrait (width-bound) ever allows. */
	@media (orientation: landscape) {
		.play-area--fs {
			flex-direction: row;
			gap: 20px;
		}
		.play-area--fs .board-wrap {
			width: auto;
			max-width: none;
			height: 100%;
			display: flex;
			align-items: center;
			justify-content: center;
		}
		.play-area--fs .board {
			/* square from height, capped so the ~200px controls column AND the
			   ~180px player column still fit */
			width: min(calc(100svh - 12px), calc(100svw - 450px));
			height: min(calc(100svh - 12px), calc(100svw - 450px));
		}
		/* The row layout would otherwise drop the strip in beside the board as a
		   bare third column of wrapped pills. Make it a proper column and put it
		   first, so it reads players -> board -> controls. There is room: at
		   851x393 the board is height-bound to ~381px, leaving ~238px spare. */
		.play-area--fs .players {
			flex-direction: column;
			flex-wrap: nowrap;
			justify-content: center;
			width: 176px;
			/* the turn pill's glow bleeds ~14px past its box and would sit under the
			   overlay's 6px edge padding */
			padding-left: 6px;
			order: -1;
		}
		/* a long name must ellipsis inside the fixed column, not push the dot out */
		.play-area--fs .players .pl-name {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
			min-width: 0;
		}
		.play-area--fs .controls {
			flex-direction: column;
			gap: 14px;
			width: 200px;
			flex: 0 0 auto;
		}
	}
	.board {
		position: relative;
		width: 100%;
		aspect-ratio: 1;
		display: grid;
		grid-template-columns: repeat(15, 1fr);
		grid-template-rows: repeat(15, 1fr);
		gap: 0;
		padding: 7px;
		box-sizing: border-box;
		border-radius: var(--radius);
		/* recessed felt: lit centre deepening to the frame */
		background:
			radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--surface) 60%, var(--bg-soft)), var(--bg-soft) 70%);
		border: 3px solid color-mix(in srgb, #fff 6%, var(--border));
		/* bevelled frame: glossy top lip, dark inner well, soft drop to the page */
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.1),
			inset 0 3px 12px rgba(0, 0, 0, 0.45),
			0 1px 0 rgba(255, 255, 255, 0.04),
			var(--shadow-lg, var(--shadow));
	}
	.cell {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	/* the neutral shared-track squares — a LIGHT classic-ludo path so each square
	   stands out on the dark board, with a dark grid line separating every cell so
	   players can see and count them. Tiles seamlessly (no radius). */
	.cell--track {
		background: linear-gradient(160deg, #f4f2fb, #e2dfee);
		box-shadow: inset 0 0 0 1px rgba(18, 14, 30, 0.32);
	}
	/* a coloured start/safe/home-lane square — bright tint on the light board.
	   --cc fallbacks are load-bearing: an empty style attribute still matches this
	   [style] selector, and an unset var() with no fallback is invalid-at-computed-
	   value-time → the background would compute to transparent (black board shows). */
	.cell--track[style] {
		background: linear-gradient(
			160deg,
			color-mix(in srgb, var(--cc, #f4f2fb) 60%, #fff),
			color-mix(in srgb, var(--cc, #e2dfee) 40%, #fff)
		);
		box-shadow: inset 0 0 0 1px rgba(18, 14, 30, 0.3);
	}
	.cell--safe {
		background: radial-gradient(
			circle at 50% 42%,
			color-mix(in srgb, var(--cc, var(--accent)) 48%, #fff),
			color-mix(in srgb, var(--cc, var(--accent)) 24%, #fff)
		);
		box-shadow: inset 0 0 0 1px rgba(18, 14, 30, 0.3);
	}
	.cell--home {
		background: linear-gradient(160deg, color-mix(in srgb, var(--cc) 72%, #fff), color-mix(in srgb, var(--cc) 55%, var(--surface)));
	}
	/* home quadrants: glossy coloured base (light top-left → colour) */
	.cell--yard {
		background: linear-gradient(150deg, color-mix(in srgb, var(--cc) 34%, var(--surface)), color-mix(in srgb, var(--cc) 16%, var(--surface)));
		box-shadow: inset 1px 1px 0 color-mix(in srgb, #fff 12%, transparent);
	}
	.cell--center {
		background: radial-gradient(circle at 50% 45%, color-mix(in srgb, var(--cc, var(--surface)) 85%, #fff), color-mix(in srgb, var(--cc, var(--surface)) 58%, var(--surface)));
	}
	.cell--gap { background: transparent; }
	.star {
		font-size: 0.82em;
		line-height: 1;
		/* darker colour so the star reads on the now-light safe cell */
		color: color-mix(in srgb, var(--cc, var(--gold)) 72%, #000);
	}

	/* tokens sit on an overlay, positioned by % so CSS can glide them */
	.token {
		position: absolute;
		width: 6.2%;
		height: 6.2%;
		transform: translate(-50%, -50%);
		border-radius: 50%;
		/* rounded glossy pawn: bright specular top-left → colour → darker rim */
		background: radial-gradient(
			circle at 34% 28%,
			color-mix(in srgb, var(--tc) 30%, #fff),
			var(--tc) 58%,
			color-mix(in srgb, var(--tc) 62%, #000) 100%
		);
		border: 2px solid rgba(255, 255, 255, 0.92);
		box-shadow: 0 3px 6px rgba(0, 0, 0, 0.5), inset 0 -2px 3px rgba(0, 0, 0, 0.3);
		padding: 0;
		cursor: default;
		/* Without this WebKit holds every tap for the double-tap-zoom window, so the
		   board feels laggy on an iPhone and instant on a desktop — which is what
		   had players tapping a token over and over. The die already had it. */
		touch-action: manipulation;
		transition: top 0.32s cubic-bezier(0.34, 1.2, 0.5, 1), left 0.32s cubic-bezier(0.34, 1.2, 0.5, 1);
		z-index: 2;
	}
	/* while the JS hop drives the transform, top/left snap to final with no glide so
	   the CSS transition doesn't double-move the token underneath the arc */
	.token--hopping {
		transition: none !important;
	}
	/* glossy specular highlight (top-left) — pure decoration, never intercepts taps */
	.token::before {
		content: '';
		position: absolute;
		inset: 14% 42% 55% 14%;
		border-radius: 50%;
		background: radial-gradient(circle at 40% 40%, rgba(255, 255, 255, 0.9), transparent 70%);
		pointer-events: none;
	}
	/* inset base ring for depth */
	.token::after {
		content: '';
		position: absolute;
		inset: 18%;
		border-radius: 50%;
		box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--tc) 70%, #000);
		opacity: 0.5;
		pointer-events: none;
	}
	.token--movable {
		cursor: pointer;
		z-index: 3;
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--tc) 60%, transparent), 0 3px 7px rgba(0, 0, 0, 0.5);
		animation: bob 1.8s ease-in-out infinite, token-glow 2.6s ease-in-out infinite;
	}
	.token--movable:hover { filter: brightness(1.12); }
	/* your own tokens carry a thin bright outline so they read at a glance */
	.token--mine {
		border-color: #fff;
	}
	/* Two of one colour on a cell is a wall opponents can't land on OR cross. Read
	   as one solid object: a dark rim binds the fanned pair together, so a refused
	   move has a visible cause. */
	.token--block {
		border-color: rgba(15, 20, 40, 0.92);
		box-shadow: 0 0 0 2px rgba(15, 20, 40, 0.55), 0 3px 6px rgba(0, 0, 0, 0.5);
	}
	@keyframes bob {
		0%, 100% { transform: translate(-50%, -50%) scale(1); }
		50% { transform: translate(-50%, -55%) scale(1.03); }
	}
	/* gentle breathe for movable tokens — animates the ring only, leaving bob to own transform */
	@keyframes token-glow {
		0%, 100% { box-shadow: 0 0 0 3px color-mix(in srgb, var(--tc) 45%, transparent), 0 3px 7px rgba(0, 0, 0, 0.5); }
		50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--tc) 28%, transparent), 0 3px 8px rgba(0, 0, 0, 0.52); }
	}

	/* dice tray: a raised panel under the board, die on a felt pad + status */
	.controls {
		display: flex;
		align-items: center;
		gap: 16px;
		margin-top: 14px;
		padding: 12px 14px 12px 12px;
		border-radius: var(--radius);
		border: 1px solid var(--border);
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), inset 0 -4px 0 rgba(0, 0, 0, 0.18), var(--shadow-sm);
	}
	.dice-wrap::before {
		content: '';
		position: absolute;
		inset: -10px;
		border-radius: 18px;
		background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--bg) 40%, var(--surface)), var(--bg));
		box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.5), 0 1px 0 rgba(255, 255, 255, 0.05);
		pointer-events: none;
	}
	/* 3D die: a CSS cube you tap to throw. The THROW lives on .dice3d (a keyframed
	   toss + tumble while the server's number is in flight) and the SETTLE lives on
	   .cube (an inline transform + transition to the final face) — deliberately on
	   two different elements, because a keyframe animation and an inline transform
	   on the same node fight each other. */
	.dice-wrap {
		flex: 0 0 auto;
		width: 60px;
		height: 60px;
		margin: 10px;
		perspective: 520px;
		position: relative;
	}
	/* ground contact: tightens as the die lifts, snaps back on landing */
	.dice-shadow {
		position: absolute;
		left: 8px;
		right: 8px;
		bottom: -7px;
		height: 7px;
		border-radius: 50%;
		background: rgba(10, 14, 28, 0.36);
		filter: blur(3px);
		transition: transform 0.28s ease, opacity 0.28s ease;
		pointer-events: none;
	}
	.dice-shadow--rolling {
		animation: dshadow 0.44s ease-in-out infinite;
	}
	@keyframes dshadow {
		0%, 100% { transform: scaleX(1); opacity: 0.85; }
		50% { transform: scaleX(0.55); opacity: 0.3; }
	}
	.dice3d {
		width: 60px;
		height: 60px;
		position: relative;
		cursor: pointer;
		touch-action: manipulation; /* a tap target — no double-tap zoom delay */
		border-radius: 14px;
		outline: none;
	}
	.dice3d[aria-disabled='true'] { cursor: default; }
	/* the toss: up, over, and back down, looping until the result lands */
	.dice3d--rolling {
		animation: dthrow 0.44s cubic-bezier(0.45, 0, 0.55, 1) infinite;
	}
	@keyframes dthrow {
		0% { transform: translateY(0) rotate(0deg) scale(1); }
		45% { transform: translateY(-26px) rotate(-14deg) scale(1.09); }
		100% { transform: translateY(0) rotate(0deg) scale(1); }
	}
	/* landing squash — plays once as .dice3d--rolling is removed */
	.dice3d:not(.dice3d--rolling) {
		animation: dland 0.34s cubic-bezier(0.3, 1.5, 0.5, 1);
	}
	@keyframes dland {
		0% { transform: translateY(-4px) scale(1.06, 0.94); }
		100% { transform: none; }
	}
	/* your-turn emphasis: a strong accent glow so it's obvious the die is waiting */
	.dice3d--live {
		filter: drop-shadow(0 0 13px color-mix(in srgb, var(--accent) 85%, transparent));
	}
	.dice3d--live::after {
		content: '';
		position: absolute;
		inset: -7px;
		border-radius: 20px;
		border: 3px solid color-mix(in srgb, var(--accent) 90%, transparent);
		box-shadow:
			0 0 16px color-mix(in srgb, var(--accent) 60%, transparent),
			inset 0 0 10px color-mix(in srgb, var(--accent) 35%, transparent);
		animation: dpulse 1.1s ease-in-out infinite;
		pointer-events: none;
	}
	@keyframes dpulse {
		0%, 100% { opacity: 0.5; transform: scale(0.9); }
		50% { opacity: 1; transform: scale(1.14); }
	}
	.cube {
		width: 60px;
		height: 60px;
		position: relative;
		transform-style: preserve-3d;
		transition: transform 0.62s cubic-bezier(0.2, 0.75, 0.3, 1);
	}
	.face {
		position: absolute;
		width: 60px;
		height: 60px;
		display: grid;
		place-items: center;
		padding: 9px;
		border-radius: 12px;
		background: linear-gradient(150deg, #fdfdff, #d7dcec);
		border: 1px solid rgba(20, 30, 55, 0.18);
		box-shadow: inset 0 0 8px rgba(20, 30, 55, 0.14);
		backface-visibility: hidden;
	}
	.face--1 { transform: rotateY(0deg) translateZ(30px); }
	.face--2 { transform: rotateY(90deg) translateZ(30px); }
	.face--3 { transform: rotateX(90deg) translateZ(30px); }
	.face--4 { transform: rotateX(-90deg) translateZ(30px); }
	.face--5 { transform: rotateY(-90deg) translateZ(30px); }
	.face--6 { transform: rotateY(180deg) translateZ(30px); }
	.fpips {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		grid-template-rows: repeat(3, 1fr);
		gap: 2px;
		width: 100%;
		height: 100%;
	}
	.pip { border-radius: 50%; }
	.pip--on {
		background: #1c2333;
		box-shadow: inset 0 -1px 1px rgba(0, 0, 0, 0.4);
	}

	.status {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
		font-size: 0.95rem;
		font-family: var(--font-display);
		font-weight: 500;
		line-height: 1.25;
	}
	.status > :first-child { font-size: 1.02rem; }
	.win { color: var(--gold); font-size: 1.05rem; }
	/* Muted on purpose — an unresolved write is not an error, and the board it is
	   waiting for nearly always arrives a moment later. */
	.syncing {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--text-dim);
	}
	.syncing-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: currentColor;
		animation: syncpulse 1s ease-in-out infinite;
	}
	@keyframes syncpulse {
		50% { opacity: 0.2; }
	}
	.roll-log {
		font-family: var(--font-body);
		font-weight: 400;
		font-size: 0.8rem;
		color: var(--text-dim);
	}
	.you-are {
		font-size: 0.8rem;
		color: var(--text-dim);
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-family: var(--font-body);
		font-weight: 400;
	}
	.you-color { text-transform: capitalize; }
	.swatch {
		width: 11px;
		height: 11px;
		border-radius: 3px;
		border: 1px solid rgba(255, 255, 255, 0.5);
	}

	@media (prefers-reduced-motion: reduce) {
		/* these were .die--* until the die grew a throw — the classes never existed,
		   so reduced motion had been silently doing nothing to it */
		.token,
		.token--movable,
		.dice3d,
		.dice3d--live,
		.dice3d--live::after,
		.dice3d--rolling,
		.dice3d:not(.dice3d--rolling),
		.dice-shadow,
		.dice-shadow--rolling,
		.syncing-dot,
		.cube {
			animation: none;
			transition: none;
		}
		.sound-btn,
		.pl,
		.fs-btn {
			transition: none;
		}
		.sound-btn:active,
		.fs-btn:active {
			transform: none;
		}
	}
</style>
