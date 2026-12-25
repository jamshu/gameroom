<script>
	import { tick, onMount, onDestroy } from 'svelte';
	import { Chess } from 'chess.js';
	import Avatar from './Avatar.svelte';
	import { playMove, playCapture, isMuted, setMuted, arm } from '$lib/sound.js';
	import { createChessClock, formatClock } from '$lib/chessclock.svelte.js';
	import { createFullscreen, portal } from '$lib/fullscreen.svelte.js';
	import { createChessTheme, BOARD_THEMES, PIECE_SETS } from '$lib/chessthemes.svelte.js';
	import { createChessEngine } from '$lib/chessengine.svelte.js';
	import { chessOutcomeText } from '$lib/shared/gamelogic.js';
	import ThemePicker from './ThemePicker.svelte';

	let { store, game, members, myUid, isPremium = false, solo = false, reviewData = null } = $props();
	let selected = $state(null); // square like 'e2'
	let error = $state('');
	// own move applied locally before the server confirms — kills the POST+poll lag
	let optimisticFen = $state(null);
	// the server position the optimistic move was played from. A plain `let`, not
	// $state: the effect below writes the overlay, so it must not depend on it.
	let optimisticBaseFen = null;

	/**
	 * Drop the optimistic move once the server position has actually changed.
	 *
	 * This used to be an unconditional `optimisticFen = null`, which read like
	 * "clear when the fen changes" but wasn't: `game` is a read-only rune prop and
	 * Svelte 5 doesn't memoise those, so reading it binds this effect to the
	 * parent's whole store. Every poll — even a chat-only one — wiped the overlay
	 * mid-flight, the piece snapped back, and then the POST response re-applied it.
	 * The effect still re-runs on every poll; comparing against the position we
	 * played from is what stops it. (A repeated position is still a distinct FEN —
	 * the halfmove/fullmove counters advance — so this can't false-negative.)
	 */
	$effect(() => {
		const serverFen = game.fen;
		if (optimisticBaseFen != null && serverFen !== optimisticBaseFen) {
			clearOverlay();
		}
	});

	/**
	 * How long to hold an optimistic move whose POST never answered.
	 *
	 * A timeout tells us nothing about whether the server applied the move, so
	 * dropping the overlay immediately was a coin flip that lost loudly: the piece
	 * snapped back and then jumped forward again seconds later. Holding it instead
	 * makes the common case (it landed) invisible — the effect above clears the
	 * overlay the moment the server position moves off the one we played from.
	 *
	 * But it MUST be bounded: `myTurn` is gated on `!optimisticFen`, so an overlay
	 * that never clears locks the player out of retrying their own move. Sized past
	 * the store's reconcile poll (~1.2s) plus a slow Odoo round trip, so the answer
	 * has had every chance to arrive before we give up on it.
	 */
	const OFFLINE_HOLD_MS = 8000;
	let offlineHoldTimer = null;

	function clearOverlay() {
		clearTimeout(offlineHoldTimer);
		offlineHoldTimer = null;
		optimisticBaseFen = null;
		optimisticFen = null;
	}

	onDestroy(() => clearTimeout(offlineHoldTimer));

	/* ---- move review ------------------------------------------------------ */

	// null = live (a new incoming move keeps a live viewer live automatically);
	// a number is a ply index into `history.fens` we're peeking at.
	let reviewPly = $state(null);

	// Only SAN is persisted, so reconstruct every position (and its from/to) by
	// replaying the move list through a fresh engine. fens[i] = position after i
	// plies; movesAt[i] = the move that produced fens[i] (null at the start).
	const history = $derived.by(() => {
		const c = new Chess();
		const fens = [c.fen()];
		const movesAt = [null];
		for (const san of game.moves) {
			let mv;
			try {
				mv = c.move(san);
			} catch {
				break;
			}
			fens.push(c.fen());
			// captured/color carried so the effect can play the take (fadeCaptured)
			movesAt.push({ from: mv.from, to: mv.to, captured: mv.captured || null, color: mv.color, flags: mv.flags });
		}
		return { fens, movesAt };
	});
	const liveIdx = $derived(game.moves.length);
	const viewIdx = $derived(reviewPly === null ? liveIdx : reviewPly);
	const reviewFen = $derived(reviewPly === null ? null : history.fens[reviewPly]);
	// the move to tint on the board: the ply being viewed, or the latest one live
	const lastMove = $derived(history.movesAt[Math.min(viewIdx, history.movesAt.length - 1)] || null);

	// Solo post-game review (premium). reviewData is indexed by the position a move
	// was made FROM: reviewData[viewIdx] classifies the move played from the
	// position on screen and carries BOTH the move played (blue) and the engine's
	// better move (green) — both legal here because the board IS that position.
	// Null for live play and the final ply.
	//
	// The playback walks every ply, but only YOUR moves get a verdict — the engine's
	// own play is not what you came to see. reviewData stays index-aligned with the
	// ply (never compacted, or every lookup would point at the wrong move); `byYou`
	// gates the lookup instead, so an opponent position simply has no hint.
	const reviewAt = $derived(reviewData && reviewPly !== null ? reviewData[viewIdx] || null : null);
	const reviewHint = $derived(reviewAt?.byYou ? reviewAt : null);

	// Auto-play the review: once a fresh reviewData lands, walk the whole game on a
	// timer so the player watches it back rather than clicking through — the
	// opponent's moves included, they just arrive without a verdict. Any manual
	// review control stops it (see stopAuto in the nav handlers).
	// Paced for reading, not for watching: a stop on one of your moves is a static
	// position plus a verdict to take in.
	const REVIEW_STEP_MS = 1900;
	let reviewAuto = null;
	// drives the ⏸/▶ label, so unlike the timer handle it has to be reactive
	let reviewPlaying = $state(false);

	function stopAuto() {
		clearInterval(reviewAuto);
		reviewAuto = null;
		reviewPlaying = false;
	}

	/** The next position in the playback, or undefined once it reaches the end. */
	const nextPly = () => {
		const n = (reviewPly ?? -1) + 1;
		return n >= liveIdx ? undefined : n;
	};

	// Starts the timer and nothing else. Deliberately reads no reactive state: it is
	// called from the effect below, which writes reviewPly — reading it here would
	// make that write re-trigger the effect.
	function runAuto() {
		reviewPlaying = true;
		reviewAuto = setInterval(() => {
			const next = nextPly();
			if (next === undefined) {
				stopAuto(); // reached the last move — hold on its verdict
				return;
			}
			reviewPly = next;
		}, REVIEW_STEP_MS);
	}

	// ⏸ stops where you are so you can sit on a verdict; ▶ picks up from there, and
	// rewinds to the start if the playback already ran out (or you went back to live).
	function toggleAuto() {
		if (reviewPlaying) {
			stopAuto();
			return;
		}
		if (!liveIdx) return;
		if (reviewPly === null || nextPly() === undefined) reviewPly = 0;
		runAuto();
	}

	$effect(() => {
		if (!reviewData) {
			stopAuto();
			return;
		}
		stopAuto();
		reviewPly = 0;
		runAuto();
	});
	onDestroy(stopAuto);

	function reviewFirst() {
		stopAuto();
		reviewPly = 0;
	}
	function reviewPrev() {
		stopAuto();
		reviewPly = Math.max(0, viewIdx - 1);
	}
	function reviewNext() {
		stopAuto();
		const n = viewIdx + 1;
		reviewPly = n >= liveIdx ? null : n;
	}
	function reviewLive() {
		stopAuto();
		reviewPly = null;
	}

	const fen = $derived(reviewFen ?? optimisticFen ?? game.fen);
	const chess = $derived(new Chess(fen));
	const myColor = $derived(game.players.w === myUid ? 'w' : game.players.b === myUid ? 'b' : null);
	// reviewing is read-only — you can't move while peeking at an old position
	const myTurn = $derived(
		myColor && chess.turn() === myColor && !game.result && !optimisticFen && reviewPly === null
	);
	const nameOf = $derived((uid) => members.find((m) => m.uid === uid)?.name || `#${uid}`);

	const FILES = 'abcdefgh';
	// black player sees the board flipped
	const squares = $derived.by(() => {
		const board = chess.board(); // ranks 8..1
		const out = [];
		for (let r = 0; r < 8; r++) {
			for (let f = 0; f < 8; f++) {
				const rr = myColor === 'b' ? 7 - r : r;
				const ff = myColor === 'b' ? 7 - f : f;
				const piece = board[rr][ff];
				out.push({
					sq: FILES[ff] + (8 - rr),
					img: piece ? theme.src(piece.color, piece.type) : null,
					label: piece ? `${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : '',
					color: piece?.color,
					dark: (rr + ff) % 2 === 1
				});
			}
		}
		return out;
	});

	const legalTargets = $derived(
		selected ? chess.moves({ square: selected, verbose: true }).map((m) => m.to) : []
	);

	/* ---- engine hint (premium) --------------------------------------------- */

	/**
	 * "What's the best move here?" — advisory only. It never plays anything: the
	 * suggestion is a highlight plus a SAN label, and the player is free to ignore
	 * it and move wherever they like.
	 *
	 * Deliberately NOT gated on `myTurn`. It analyses whatever position is on
	 * screen, which is what makes "what is my opponent's best reply?" and "what
	 * should I have played ten moves ago?" work — the latter for free, because
	 * `fen` already resolves review and optimistic precedence.
	 *
	 * The gate is `isPremium`, and it is presentational: the engine runs in this
	 * browser, so there is no request for the server to refuse. See the premium
	 * flag's own comments in src/lib/server/premium.js.
	 */
	// Created unconditionally — this allocates nothing but closures. The Worker and
	// the ~656 KB of WASM behind it are not fetched until `analyse` is first called,
	// and the only path there is a button that renders for premium users only. That
	// also keeps `isPremium` reactive: a flag that resolves after mount (the session
	// check is async) still gets a working button rather than a dead one.
	const engine = createChessEngine();
	// { fen, from, to, san } for a real suggestion, or { fen, san: null } when the
	// position has no move at all. It always carries the fen it answers, which is
	// what the staleness check below keys on.
	let hint = $state(null);

	onDestroy(() => engine.dispose());

	// A hint is only meaningful for the position it was computed for. Searches take
	// ~a second and this button works on the opponent's turn, so an incoming move
	// lands mid-search routinely; so does stepping through history. Same guard the
	// optimistic overlay makes against `optimisticBaseFen` further up.
	$effect(() => {
		if (hint && hint.fen !== fen) hint = null;
	});

	async function askHint() {
		if (engine.busy) return;
		const asked = fen;
		error = '';
		hint = null;
		try {
			const best = await engine.analyse(asked);
			// Superseded while we waited — the board has moved on, so drop it rather
			// than highlight squares the move is no longer legal on.
			if (asked !== fen) return;
			hint = best || { fen: asked, san: null };
		} catch (e) {
			error = e?.message || 'Could not reach the engine';
		}
	}

	/* ---- board / piece theme + hover tilt --------------------------------- */

	const theme = createChessTheme();
	let showThemes = $state(false);

	// The tilt writes inline styles straight to the DOM rather than through
	// $state: it fires on every pointermove, and routing 64 squares' worth of
	// that through reactivity would re-render the board on mouse movement.
	const TILT_DEG = 14; // the zoom + lift come from CSS :hover; this is the parallax
	let reduceMotion = false;
	$effect(() => {
		reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	});

	function tiltMove(e) {
		// tilt is a mouse affordance — on touch there is no hover to leave, and a
		// dragged finger would strand a piece mid-tilt
		if (reduceMotion || e.pointerType !== 'mouse') return;
		const el = e.currentTarget;
		const lift = el.querySelector('.lift');
		if (!lift) return; // empty square — nothing to tilt
		const r = el.getBoundingClientRect();
		const px = (e.clientX - r.left) / r.width - 0.5;
		const py = (e.clientY - r.top) / r.height - 0.5;
		lift.style.transition = 'transform .06s linear';
		lift.style.transform = `rotateX(${(-py * TILT_DEG).toFixed(2)}deg) rotateY(${(px * TILT_DEG).toFixed(2)}deg)`;
		const shadow = el.querySelector('.contact');
		if (shadow) {
			shadow.style.transform = `translateX(calc(-50% + ${(-px * 14).toFixed(1)}px)) translateY(${(-py * 5).toFixed(1)}px) scale(${(1 - Math.abs(px) * 0.14).toFixed(3)})`;
		}
		const sheen = el.querySelector('.sheen');
		if (sheen) {
			sheen.style.opacity = '1';
			sheen.style.background = `radial-gradient(circle at ${((px + 0.5) * 100).toFixed(0)}% ${((py + 0.5) * 100).toFixed(0)}%, rgba(255,255,255,.6), rgba(255,255,255,0) 58%)`;
		}
	}

	function tiltLeave(e) {
		const el = e.currentTarget;
		const lift = el.querySelector('.lift');
		if (lift) {
			lift.style.transition = 'transform .55s cubic-bezier(.22,.61,.36,1)';
			lift.style.transform = 'rotateX(0deg) rotateY(0deg)';
		}
		const shadow = el.querySelector('.contact');
		if (shadow) shadow.style.transform = 'translateX(-50%) translateY(0) scale(1)';
		const sheen = el.querySelector('.sheen');
		if (sheen) sheen.style.opacity = '0';
	}

	/* ---- piece movement animation ----------------------------------------- */

	// Pieces are rendered from the FEN, so a move would otherwise teleport. After
	// the DOM settles we measure the from/to squares and play the piece in from
	// its old position (a FLIP): no per-piece identity tracking needed, which
	// castling, captures and promotions would all complicate.
	let boardEl = $state(null);
	const SLIDE_MS = 280;

	function slide(from, to, mv = null) {
		if (reduceMotion || !boardEl) return;
		// castling: the rook travels too, not just the king
		const rank = mv?.color === 'w' ? '1' : '8';
		if (mv?.flags?.includes('k')) slide('h' + rank, 'f' + rank);
		if (mv?.flags?.includes('q')) slide('a' + rank, 'd' + rank);
		const a = boardEl.querySelector(`[data-sq="${from}"]`);
		const b = boardEl.querySelector(`[data-sq="${to}"]`);
		const mover = b?.querySelector('.lift');
		if (!a || !b || !mover) return;
		const ra = a.getBoundingClientRect();
		const rb = b.getBoundingClientRect();
		const dx = ra.left - rb.left;
		const dy = ra.top - rb.top;
		if (!dx && !dy) return;
		// a taken piece recedes as the mover arrives on its square
		if (mv?.captured) fadeCaptured(b, mv);
		// the sliding piece rides above its neighbours and lifts slightly mid-travel
		// (chess.com "pick up and place"), then drops onto the square
		b.style.zIndex = '5';
		const done = () => { b.style.zIndex = ''; };
		mover
			.animate(
				[
					{ transform: `translate(${dx}px, ${dy}px) scale(1)` },
					{ transform: `translate(${(dx * 0.5).toFixed(1)}px, ${(dy * 0.5).toFixed(1)}px) scale(1.1)`, offset: 0.5 },
					{ transform: 'translate(0px, 0px) scale(1)' }
				],
				{ duration: SLIDE_MS, easing: 'cubic-bezier(.25,.8,.25,1)' }
			)
			.finished.then(done, done);
		// the landing piece gets a soft pop + shadow, softer than the old flash
		const img = mover.querySelector('.piece');
		if (img) {
			img.animate(
				[
					{ filter: 'brightness(1.18) drop-shadow(0 9px 11px rgba(0,0,0,.45))' },
					{ filter: 'brightness(1) drop-shadow(0 3px 4px rgba(0,0,0,.34))' }
				],
				{ duration: SLIDE_MS + 120, easing: 'ease-out' }
			);
		}
	}

	/**
	 * The mover renders from the new FEN, so the taken piece is already gone. Drop a
	 * transient copy on the square and let it shrink away under the incoming piece.
	 * (En-passant takes on an adjacent square — rare; a ghost on `to` reads fine.)
	 */
	function fadeCaptured(sqEl, mv) {
		const capColor = mv.color === 'w' ? 'b' : 'w';
		const ghost = document.createElement('img');
		ghost.src = theme.src(capColor, mv.captured);
		ghost.className = 'capture-ghost';
		sqEl.appendChild(ghost);
		ghost
			.animate(
				[
					{ opacity: 1, transform: 'scale(1) rotate(0deg)' },
					{ opacity: 0, transform: 'scale(.35) rotate(-14deg)' }
				],
				{ duration: 240, easing: 'ease-in' }
			)
			.finished.finally(() => ghost.remove());
	}

	// The engine's better move is shown with colour only — the green `sq--best`
	// squares plus the "Best was X" label. It is deliberately NOT played out on the
	// board: the board never actually changes there, so any preview has to slide the
	// piece back, and that back-and-forth reads as noise. Same presentation the live
	// premium hint uses (see `hint` and `hintBar` below).

	/* ---- drag to move ------------------------------------------------------ */

	// Native-app feel: press a piece and it follows the finger, drop it on a
	// target square. A press that never travels stays a tap (onclick handles it).
	let drag = null; // plain let: written on every pointermove
	let dragEndedAt = 0;

	function dragStart(e, sq) {
		if (!myTurn || e.button > 0 || chess.get(sq)?.color !== myColor) return;
		const lift = e.currentTarget.querySelector('.lift');
		if (!lift) return;
		drag = { sq, el: e.currentTarget, lift, x0: e.clientX, y0: e.clientY, moved: false };
		e.currentTarget.setPointerCapture?.(e.pointerId);
	}

	function dragMove(e) {
		if (!drag) return tiltMove(e);
		const dx = e.clientX - drag.x0;
		const dy = e.clientY - drag.y0;
		if (!drag.moved) {
			if (Math.hypot(dx, dy) < 6) return;
			drag.moved = true;
			selected = drag.sq;
			drag.el.style.zIndex = '6';
		}
		drag.lift.style.transition = 'none';
		// lifted under the finger, a touch above it so the piece isn't hidden
		drag.lift.style.transform = `translate(${dx}px, ${dy - (e.pointerType === 'touch' ? 24 : 0)}px) scale(1.25)`;
	}

	function dragEnd(e) {
		const d = drag;
		drag = null;
		if (!d) return;
		d.el.style.zIndex = '';
		if (!d.moved) return; // a tap — onclick selects / moves
		dragEndedAt = performance.now();
		const to = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-sq]')?.dataset.sq;
		if (to && to !== d.sq && legalTargets.includes(to)) {
			const r = boardEl.querySelector(`[data-sq="${to}"]`).getBoundingClientRect();
			d.lift.style.transform = '';
			tap(to, { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 });
			return;
		}
		// not a legal drop: glide back home, keep the piece selected
		const from = d.lift.style.transform;
		d.lift.style.transform = '';
		d.lift.animate([{ transform: from }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
	}

	function squareClick(sq) {
		if (performance.now() - dragEndedAt < 350) return; // the click a drag leaves behind
		tap(sq);
	}

	/** A piece landing, or a heavier thwack when it takes something. */
	function playMoveSound(mv) {
		if (mv?.captured) playCapture();
		else playMove();
	}

	// My own move renders optimistically, so it is animated and sounded the moment
	// it is played; remember it so the server echo doesn't replay either.
	let selfAnimated = null; // plain let — must not drive rendering
	let seenPly = null;

	$effect(() => {
		const n = game.moves.length;
		const mv = history.movesAt[Math.min(n, history.movesAt.length - 1)] || null;
		if (seenPly === null || n < seenPly) {
			seenPly = n; // first render, or a rematch reset — nothing to play in
			return;
		}
		if (n === seenPly) return;
		seenPly = n;
		if (reviewPly !== null) return; // reviewing an old position
		if (selfAnimated && mv && selfAnimated.from === mv.from && selfAnimated.to === mv.to) {
			selfAnimated = null; // already slid + sounded locally when I played it
			return;
		}
		if (mv) {
			slide(mv.from, mv.to, mv);
			// state-driven, so spectators and the waiting player hear it too
			playMoveSound(mv);
		}
	});

	/* ---- sound ------------------------------------------------------------ */

	let muted = $state(false);
	onMount(() => {
		muted = isMuted();
		arm(); // bind the autoplay unlock now, or the first move would be silent
	});
	function toggleMute() {
		muted = !muted;
		setMuted(muted);
	}

	/* ---- clock ------------------------------------------------------------ */

	// Who claims a win on time first. Tiered so the normal case is one request,
	// but a closed opponent tab can't leave the room stuck forever.
	const claimRole = $derived.by(() => {
		if (!myColor) return { spectator: 0 };
		return game.clock?.ticking === myColor ? 'mover' : 'opponent';
	});

	const clock = createChessClock(
		() => ({ v: game.v, clock: game.clock, result: game.result, role: claimRole }),
		() => act('chess/flag')
	);

	async function act(path) {
		try {
			await store.post(path, {});
		} catch (e) {
			error = e.message;
		}
	}

	// Authoritative state moved on, so whatever a failed post complained about is
	// now answered. Matters most for a dropped connection: api() can't tell whether
	// the server got the move, so it warns — and if it did land, that warning would
	// otherwise sit over an already-correct board until the next action.
	let clearedAtV = null;
	$effect(() => {
		const v = game.v;
		if (v !== clearedAtV) {
			clearedAtV = v;
			error = '';
		}
	});

	const lowTime = (ms) => ms != null && ms <= 30000;

	// Fullscreen clocks sit on each player's own side: my clock at the bottom (the
	// board already flips so my pieces are at the bottom), the opponent's at the
	// top. Spectators get the standard white-bottom / black-top orientation.
	const bottomColor = $derived(myColor || 'w');
	const topColor = $derived(bottomColor === 'w' ? 'b' : 'w');
	const kingGlyph = (c) => (c === 'w' ? '♔' : '♚');

	// Display only: pieces each side has taken (missing from the opponent's set)
	// plus the material lead, for the player bars. Promotions can push a count past
	// the start set, so missing counts clamp at 0.
	const START_SET = { q: 1, r: 2, b: 2, n: 2, p: 8 };
	const PIECE_VAL = { q: 9, r: 5, b: 3, n: 3, p: 1 };
	const captured = $derived.by(() => {
		const left = { w: {}, b: {} };
		for (const row of chess.board()) for (const p of row) if (p) left[p.color][p.type] = (left[p.color][p.type] || 0) + 1;
		const out = { w: { list: [], pts: 0 }, b: { list: [], pts: 0 } };
		for (const taker of ['w', 'b']) {
			const victim = taker === 'w' ? 'b' : 'w';
			for (const t of Object.keys(START_SET)) {
				const n = Math.max(0, START_SET[t] - (left[victim][t] || 0));
				for (let i = 0; i < n; i++) out[taker].list.push({ color: victim, type: t });
				out[taker].pts += n * PIECE_VAL[t];
			}
		}
		return out;
	});

	/* ---- resign / draw ---------------------------------------------------- */

	const drawOfferedByMe = $derived(!!game.drawOffer && game.drawOffer === myUid);
	const drawOfferedToMe = $derived(!!game.drawOffer && game.drawOffer !== myUid && !!myColor);

	/* Why the game ended, for the result chip. The wording comes from the shared
	   helper so this chip and the room's announcement banner cannot drift — they
	   already had: the chip said "by resignation" while the banner said nothing,
	   and neither of them named a checkmate or a loss on time. */
	const resultText = $derived.by(() => {
		if (!game.result) return '';
		const winnerUid = game.players[game.result];
		const text = chessOutcomeText(game.result, game.endReason, nameOf(winnerUid), winnerUid === myUid);
		return game.result === 'draw' ? `${text} 🤝` : `${text}! 🏆`;
	});

	async function resign() {
		if (!confirm('Resign this game?')) return;
		await act('chess/resign');
	}
	async function offerDraw() {
		if (!confirm('Offer a draw?')) return;
		try {
			await store.post('chess/draw', { action: 'offer' });
		} catch (e) {
			error = e.message;
		}
	}
	async function respondDraw(action) {
		if (action === 'accept' && !confirm('Accept the draw?')) return;
		try {
			await store.post('chess/draw', { action });
		} catch (e) {
			error = e.message;
		}
	}

	/* ---- fullscreen -------------------------------------------------------- */

	let boardWrap = $state(null);
	const fs = createFullscreen(() => boardWrap);

	async function tap(sq, drop = null) {
		error = '';
		if (!myTurn) return;
		if (selected && legalTargets.includes(sq)) {
			const from = selected;
			selected = null;
			// optimistic: move renders instantly, server confirms via poll
			const local = new Chess(fen);
			let played;
			try {
				played = local.move({ from, to: sq, promotion: 'q' });
				optimisticBaseFen = game.fen; // the position the server is still on
				optimisticFen = local.fen();
			} catch {
				return;
			}
			// play the piece across as soon as it has rendered on its new square
			selfAnimated = { from, to: sq };
			tick().then(() => {
				if (!drop) return slide(from, sq, played);
				// dragged: settle from where the finger let go
				const lift = boardEl?.querySelector(`[data-sq="${sq}"] .lift`);
				if (!lift) return;
				lift.animate([{ transform: `translate(${drop.x}px, ${drop.y}px) scale(1.15)` }, { transform: 'none' }], {
					duration: 140,
					easing: 'ease-out'
				});
				if (played.captured) fadeCaptured(lift.parentElement, played);
			});
			playMoveSound({ captured: !!played.captured });
			try {
				await store.post('chess/move', { from, to: sq });
			} catch (e) {
				if (e?.offline) {
					// The response never arrived, so the move may well have landed.
					// Keep it on the board ("Sending…") and let the store's reconcile
					// poll settle it; roll back only if nothing has answered by then.
					//
					// The complaint goes in the TIMER, not here: raising it now would
					// warn about a move that is probably fine, and staying silent
					// when the timer fires would snap the piece back with no
					// explanation at all — worse than the banner it replaced. If the
					// move did land, the $effect above clears this timer first, so
					// the message is never shown. If it didn't, `game.v` hasn't moved
					// either, so the clearedAtV effect won't wipe it.
					clearTimeout(offlineHoldTimer);
					offlineHoldTimer = setTimeout(() => {
						clearOverlay();
						error = e.message;
					}, OFFLINE_HOLD_MS);
				} else {
					clearOverlay(); // the server actually rejected it
					error = e.message;
				}
			}
			return;
		}
		const piece = chess.get(sq);
		selected = piece && piece.color === myColor ? sq : null;
	}
</script>

<div class="card chess-card">
	<!-- each player on their own side: opponent bar above the board, my bar below -->
	{#snippet playerBar(color)}
		{@const other = color === 'w' ? 'b' : 'w'}
		{@const lead = captured[color].pts - captured[other].pts}
		<div class="chess-player" class:chess-player--turn={!game.result && chess.turn() === color}>
			<span class="cp-avatar">
				<Avatar uid={game.players[color]} name={nameOf(game.players[color])} size={38} />
				<img class="mini" src={theme.src(color, 'K')} alt={color === 'w' ? 'white' : 'black'} />
			</span>
			<span class="cp-info">
				<span class="side-name">{nameOf(game.players[color])}</span>
				<span class="cp-caps" aria-hidden="true">
					{#if !captured[color].list.length}<span class="cp-side">{color === 'w' ? 'White' : 'Black'}</span>{/if}
					{#each captured[color].list as c, i (i)}
						<img class="cap" class:cap--new={c.type !== captured[color].list[i - 1]?.type} src={theme.src(c.color, c.type)} alt="" />
					{/each}
					{#if lead > 0}<span class="cp-lead">+{lead}</span>{/if}
				</span>
			</span>
			{#if game.clock}
				<span class="clock" class:clock--live={clock.ticking === color} class:clock--low={lowTime(clock[color])}>
					{formatClock(clock[color])}
				</span>
			{/if}
		</div>
	{/snippet}

	{@render playerBar(topColor)}

	<!-- Everything below is a snippet so it can render EITHER in the card or inside
	     the portaled .board-wrap, never both. Fullscreen moves .board-wrap to <body>
	     and covers the card with an opaque overlay, so a second copy would not just
	     be untidy — it would still be reachable by keyboard behind the overlay. -->
	{#snippet statusLine()}
		{#if game.result}
			<p class="chip chip--green" style="margin-bottom:10px;">{resultText}</p>
		{:else}
			<p class="muted" style="margin-bottom:10px;">
				{myColor
					? myTurn
						? 'Your move'
						: optimisticFen
							? 'Sending…'
							: `Waiting for ${nameOf(chess.turn() === 'w' ? game.players.w : game.players.b)}…`
					: `Spectating — ${nameOf(chess.turn() === 'w' ? game.players.w : game.players.b)} to move`}
			</p>
		{/if}
		{#if error}<p class="error-text">{error}</p>{/if}
	{/snippet}

	{#snippet reviewBar()}
		{#if game.moves.length}
			<div class="review">
				<button class="btn btn--ghost btn--sm" onclick={reviewFirst} disabled={viewIdx === 0} title="First move">⏮</button>
				<button class="btn btn--ghost btn--sm" onclick={reviewPrev} disabled={viewIdx === 0} title="Previous move">◀</button>
				<span class="review-pos">
					{#if reviewPly === null}live{:else}move {viewIdx}/{liveIdx}{/if}
				</span>
				<button class="btn btn--ghost btn--sm" onclick={reviewNext} disabled={reviewPly === null} title="Next move">▶</button>
				<!-- not optional: myTurn is gated on reviewPly === null, so without a way
				     back to live a reviewing player cannot move at all -->
				<button class="btn btn--ghost btn--sm" onclick={reviewLive} disabled={reviewPly === null} title="Back to live">⏭</button>
				<!-- review only: this bar is also the live-game history browser, where
				     there is nothing to play back. Labelled rather than a bare ▶ glyph,
				     which the next-move button already owns. -->
				{#if reviewData}
					<button
						class="btn btn--ghost btn--sm review-play"
						onclick={toggleAuto}
						title={reviewPlaying ? 'Pause playback' : 'Play through the game'}
					>
						{reviewPlaying ? '⏸ Pause' : '▶ Play'}
					</button>
				{/if}
			</div>
		{/if}
	{/snippet}

	{#snippet reviewInfo()}
		{#if reviewHint}
			<div class="review-info" data-tag={reviewHint.tag}>
				<span class="tag">{reviewHint.tag}</span>
				{#if reviewHint.playedSan}
					<span class="played">You played <b>{reviewHint.playedSan}</b></span>
				{/if}
				{#if reviewHint.best?.san && reviewHint.best.san !== reviewHint.playedSan}
					<span class="better">Best was <b>{reviewHint.best.san}</b></span>
				{/if}
			</div>
		{/if}
	{/snippet}

	{#snippet hintBar()}
		<!-- Deliberately still offered after the game has a result: the review bar
		     outlives the game too, and "what should I have played?" on a game you
		     just lost is the most useful thing the engine does. Terminal positions
		     answer "No moves here" rather than hanging. -->
		{#if isPremium}
			<div class="hint">
				<button class="btn btn--ghost btn--sm" onclick={askHint} disabled={engine.busy}>
					{engine.busy ? '💡 Thinking…' : '💡 Best move'}
				</button>
				{#if hint}
					<span class="hint-san">
						{#if hint.san}Best: <b>{hint.san}</b>{:else}No moves here{/if}
					</span>
				{/if}
			</div>
		{/if}
	{/snippet}

	{#snippet drawOfferBlock()}
		{#if drawOfferedToMe}
			<div class="draw-offer">
				<span>{nameOf(game.drawOffer)} offers a draw</span>
				<span class="draw-actions">
					<button class="btn btn--sm" onclick={() => respondDraw('accept')}>Accept</button>
					<button class="btn btn--ghost btn--sm" onclick={() => respondDraw('decline')}>Decline</button>
				</span>
			</div>
		{:else if drawOfferedByMe && !game.result}
			<p class="muted" style="margin-top:10px;">Draw offered — waiting for a reply…</p>
		{/if}
	{/snippet}

	{#snippet matchActions()}
		{#if myColor && !game.result}
			{#if !solo}
				<button class="btn btn--ghost btn--sm tb" onclick={offerDraw} disabled={!!game.drawOffer}><span class="tb-ic">½</span> <span class="tb-lbl">Offer draw</span></button>
			{/if}
			<button class="btn btn--ghost btn--sm btn--danger tb" onclick={resign}><span class="tb-ic">⚑</span> <span class="tb-lbl">Resign</span></button>
		{/if}
	{/snippet}

	<div class="board-wrap" class:board-wrap--fs={fs.isFs} bind:this={boardWrap} use:portal={fs.isFs}>
		<div class="board" style={theme.style} bind:this={boardEl}>
			{#each squares as s, i (s.sq)}
				<button
					class="sq {s.dark ? 'sq--dark' : ''} {selected === s.sq ? 'sq--sel' : ''} {legalTargets.includes(s.sq) ? 'sq--hint' : ''}"
					class:sq--last={!reviewHint && lastMove && (lastMove.from === s.sq || lastMove.to === s.sq)}
					class:sq--played={reviewHint?.played &&
						(reviewHint.played.from === s.sq || reviewHint.played.to === s.sq)}
					class:sq--best={(hint?.san && (hint.from === s.sq || hint.to === s.sq)) ||
						(reviewHint?.best && (reviewHint.best.from === s.sq || reviewHint.best.to === s.sq))}
					class:sq--occupied={!!s.img}
					class:sq--mine={myTurn && s.color === myColor}
					data-sq={s.sq}
					onclick={() => squareClick(s.sq)}
					onpointerdown={(e) => dragStart(e, s.sq)}
					onpointermove={dragMove}
					onpointerup={dragEnd}
					onpointercancel={dragEnd}
					onpointerleave={tiltLeave}
				>
					{#if i % 8 === 0}<span class="coord coord--rank" aria-hidden="true">{s.sq[1]}</span>{/if}
					{#if i >= 56}<span class="coord coord--file" aria-hidden="true">{s.sq[0]}</span>{/if}
					{#if s.img}
						<span class="glow"></span>
						<span class="contact"></span>
						<span class="lift">
							<img class="piece" src={s.img} alt={s.label} draggable="false" />
							<span class="sheen"></span>
						</span>
					{/if}
				</button>
			{/each}
		</div>
		{#if fs.isFs}
			<button class="btn btn--ghost btn--sm fs-btn" onclick={fs.toggle} title="Exit fullscreen (Esc)">✕ Exit</button>
		{/if}
		{#if fs.isFs && game.clock}
			<div class="fs-player fs-player--top">
				<span class="side-name">{nameOf(game.players[topColor])}</span>
				<span class="clock" class:clock--live={clock.ticking === topColor} class:clock--low={lowTime(clock[topColor])}>
					{kingGlyph(topColor)} {formatClock(clock[topColor])}
				</span>
			</div>
			<div class="fs-player fs-player--bottom">
				<span class="side-name">{nameOf(game.players[bottomColor])}</span>
				<span class="clock" class:clock--live={clock.ticking === bottomColor} class:clock--low={lowTime(clock[bottomColor])}>
					{kingGlyph(bottomColor)} {formatClock(clock[bottomColor])}
				</span>
			</div>
		{/if}
		{#if fs.isFs}
			<!-- All absolutely positioned. The board is dead-centre only because it is
			     the SOLE in-flow child of this flex column; an in-flow row here would
			     shift it and break the centring assertion in chess-fullscreen.spec.js. -->
			<div class="fs-status">{@render statusLine()}</div>
			<div class="fs-draw">{@render drawOfferBlock()}</div>
			<div class="fs-controls">
				{@render reviewInfo()}
				{@render reviewBar()}
				{@render hintBar()}
				{@render matchActions()}
			</div>
		{/if}
	</div>

	{@render playerBar(bottomColor)}

	{#if !fs.isFs}
		<div class="status-row">{@render statusLine()}</div>
		{@render reviewInfo()}
		{@render reviewBar()}
		{@render hintBar()}
		{@render drawOfferBlock()}
	{/if}

	<div class="game-actions">
		<!-- Theme and mute deliberately stay card-only; they are not match controls
		     and the fullscreen overlay has no room to spare. -->
		{#if !fs.isFs}
			{@render matchActions()}
			<!-- the exit copy lives in the portaled .board-wrap; only one renders -->
			<button class="btn btn--ghost btn--sm fs-btn tb" onclick={fs.toggle} title="Fullscreen board">
				<span class="tb-ic">⛶</span> <span class="tb-lbl">Fullscreen</span>
			</button>
		{/if}
		<button
			class="btn btn--ghost btn--sm tb"
			class:tb--on={showThemes}
			onclick={() => (showThemes = !showThemes)}
			aria-expanded={showThemes}
		>
			<span class="tb-ic">🎨</span> <span class="tb-lbl">Theme</span>
		</button>
		<button
			class="btn btn--ghost btn--sm tb"
			onclick={toggleMute}
			aria-label={muted ? 'Turn move sounds on' : 'Turn move sounds off'}
			title={muted ? 'Move sounds off' : 'Move sounds on'}
		>
			<span class="tb-ic">{muted ? '🔇' : '🔊'}</span> <span class="tb-lbl">Sound</span>
		</button>
	</div>

	{#if showThemes}
		<ThemePicker
			groups={[
				{
					label: 'Board',
					selected: theme.board,
					onselect: (id) => theme.setBoard(id),
					options: BOARD_THEMES.map((t) => ({
						id: t.id,
						label: t.label,
						swatch: { colors: [t.light, t.dark] }
					}))
				},
				{
					label: 'Pieces',
					selected: theme.pieces,
					onselect: (id) => theme.setPieces(id),
					options: PIECE_SETS.map((p) => ({
						id: p.id,
						label: p.label,
						swatch: { img: `/pieces/${p.id}/wN.svg` }
					}))
				}
			]}
		/>
	{/if}

	{#if game.moves.length}
		<p class="muted moves">{game.moves.join(' ')}</p>
	{/if}
</div>

<style>
	/* Frameless host: the board and its bars sit straight on the page like a
	   native chess app, rather than as a card nested in the page's card. Keeps
	   the .card class for anything that selects on it. */
	.chess-card {
		padding: 0;
		background: none;
		border: none;
		box-shadow: none;
		display: flex;
		flex-direction: column;
	}
	@media (hover: hover) {
		.chess-card:hover {
			border-color: transparent;
		}
	}

	/* a player row: avatar + name + captured pieces on the left, clock on the right */
	.chess-player {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
		margin-block: 10px;
		padding: 8px 12px 8px 8px;
		border-radius: 18px;
		background: linear-gradient(180deg, color-mix(in srgb, var(--surface-2) 70%, transparent), color-mix(in srgb, var(--surface) 60%, transparent));
		box-shadow:
			inset 0 1px 0 color-mix(in srgb, var(--text) 7%, transparent),
			var(--shadow-sm);
		transition: box-shadow 0.25s ease;
	}
	/* side to move: a soft accent edge so whose turn it is reads at a glance */
	.chess-player--turn {
		box-shadow:
			inset 0 1px 0 color-mix(in srgb, var(--text) 7%, transparent),
			inset 3px 0 0 var(--accent),
			0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent),
			0 6px 22px -8px color-mix(in srgb, var(--accent) 55%, transparent);
	}
	.cp-avatar {
		position: relative;
		flex: none;
		display: grid;
		border-radius: 50%;
		box-shadow: 0 0 0 2px var(--bg), 0 0 0 3px var(--border);
	}
	.chess-player--turn .cp-avatar {
		box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--accent);
	}
	.cp-avatar :global(.avatar) {
		border-radius: 50%;
	}
	/* side badge: the king of this player's colour, tucked on the avatar */
	.mini {
		position: absolute;
		right: -6px;
		bottom: -6px;
		width: 20px;
		height: 20px;
		padding: 1px;
		border-radius: 50%;
		background: var(--surface-2);
		box-shadow: 0 0 0 2px var(--bg);
	}
	.cp-info {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
		gap: 2px;
	}
	.side-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-weight: 700;
		font-size: 0.98rem;
		line-height: 1.2;
	}
	.cp-caps {
		display: flex;
		align-items: center;
		min-height: 18px;
		overflow: hidden;
	}
	.cap {
		width: 18px;
		height: 18px;
		margin-left: -9px; /* same-type pieces stack like a chess.com tray */
		filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.45));
	}
	.cap:first-child {
		margin-left: 0;
	}
	.cap--new:not(:first-child) {
		margin-left: -3px;
	}
	.cp-side {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-faint, var(--text-dim));
	}
	.cp-lead {
		margin-left: 6px;
		font-size: 0.75rem;
		font-weight: 700;
		color: var(--text-dim);
	}
	.clock {
		font-variant-numeric: tabular-nums;
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 1.15rem;
		min-width: 76px;
		text-align: center;
		padding: 6px 12px;
		border-radius: 12px;
		background: color-mix(in srgb, var(--bg) 70%, #000);
		box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.45), inset 0 -1px 0 color-mix(in srgb, var(--text) 6%, transparent);
		color: var(--text-dim);
	}
	.chess-player .clock {
		margin-left: auto;
	}
	/* the side actually burning time — a lit clock face */
	.clock--live {
		color: #1a1424;
		background: linear-gradient(180deg, #fff, #e9e4f2);
		box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.14), 0 4px 14px -4px rgba(255, 255, 255, 0.35);
	}
	.clock--low {
		color: #fff;
		background: linear-gradient(180deg, color-mix(in srgb, var(--red) 92%, #fff), var(--red));
		box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.2), 0 4px 16px -4px var(--red);
	}

	.board-wrap {
		position: relative;
	}
	.board {
		position: relative;
		display: grid;
		grid-template-columns: repeat(8, 1fr);
		aspect-ratio: 1;
		width: 100%;
		margin-inline: auto;
		box-sizing: border-box;
		/* the room page raises this while a game is on and chat is hidden; the
		   fallback is the lobby/standalone size. Squares and pieces are sized in
		   %, so the board just scales. */
		max-width: var(--board-cap, 520px);
		/* Rich frame: a dark bevelled rim with a lit top edge, a faint outer ring
		   and a deep soft drop shadow, so the board sits on the page like an object. */
		border: 5px solid #120e19;
		border-radius: 16px;
		box-shadow:
			0 0 0 1px color-mix(in srgb, #fff 10%, transparent),
			0 1px 0 1px color-mix(in srgb, #fff 14%, transparent),
			0 24px 48px -16px rgba(0, 0, 0, 0.75),
			0 8px 18px -6px rgba(0, 0, 0, 0.5);
		overflow: hidden;
	}
	/* glassy top-light over the whole surface; never intercepts taps */
	.board::after {
		content: '';
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: 4;
		background: linear-gradient(160deg, rgba(255, 255, 255, 0.1), transparent 38%, transparent 70%, rgba(0, 0, 0, 0.1));
		box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
		border-radius: 11px;
	}
	/* subtle coordinates in the corner squares, tinted off the opposite square
	   colour so they read on any board theme */
	.coord {
		position: absolute;
		font-size: clamp(8px, 2.2vw, 12px);
		font-weight: 700;
		line-height: 1;
		pointer-events: none;
		user-select: none;
		color: var(--sq-d, #779556);
		opacity: 0.9;
		z-index: 1;
	}
	.sq--dark .coord {
		color: var(--sq-l, #ebecd0);
	}
	.coord--rank {
		top: 4%;
		left: 5%;
	}
	.coord--file {
		bottom: 3%;
		right: 6%;
	}
	/* Fullscreen. On mobile this is the ONLY path (native requestFullscreen is
	   gated to desktop in the script) because it's the robust one. The key mobile
	   fix: size by `svh`, the SMALL viewport height — `dvh`/`vh` track the large
	   viewport that includes the space behind the browser's collapsing toolbar, so
	   the board was being sized too tall and clipped/pushed off-screen on phones. */
	.board-wrap--fs {
		position: fixed;
		inset: 0; /* fill the real viewport exactly, so centring is true centre.
		             (height:100svh resolved TALLER than the viewport and pushed the
		             board below centre — the "blank space at top" bug.) */
		z-index: 100;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		overflow: hidden;
		background: var(--bg);
		/* the ancestor's safe-area padding doesn't follow us into the top layer.
		   Zero horizontal padding (only the notch inset) so the board reaches the
		   true screen edges like chess.com — width is what caps it in portrait. */
		/* The two bands are DELIBERATELY unequal, and the padding is how the board
		   gets pushed up off the bottom one.

		   The bottom has to hold two things — the clock strip (8..36) and the
		   review/match controls above it (46..~82) — while the top holds the clock
		   strip and a one-line status (40..~60). Splitting the reserve evenly, which
		   is what plain centring does, gave both 74px and the buttons sat 12px INTO
		   the bottom rank of pieces on every height-bound viewport.

		   Padding works here precisely because it does not move the controls: an
		   absolutely positioned child anchors to the PADDING box, which padding does
		   not shift, while the in-flow board centres inside the CONTENT box. So the
		   board rises and everything pinned to an edge stays put. */
		--fs-top: 78px;
		--fs-bottom: 112px;
		--fs-reserve: calc(var(--fs-top) + var(--fs-bottom));
		padding: calc(var(--fs-top) + env(safe-area-inset-top)) env(safe-area-inset-right)
			calc(var(--fs-bottom) + env(safe-area-inset-bottom)) env(safe-area-inset-left);
	}
	/* chess.com layout: each player's clock on their own side — opponent pinned to
	   the top, me to the bottom — with ONLY the board centred in between, so it
	   sits dead centre with no floating gap. */
	.board-wrap--fs .fs-player {
		position: absolute;
		display: flex;
		align-items: center;
		gap: 8px;
		max-width: 70%;
	}
	/* opponent strip spans the top (name left, clock right) */
	.board-wrap--fs .fs-player--top {
		top: calc(8px + env(safe-area-inset-top));
		left: 12px;
		right: 12px;
		max-width: none;
		justify-content: space-between;
	}
	/* my strip sits bottom-left; the exit button takes the bottom-right */
	.board-wrap--fs .fs-player--bottom {
		bottom: calc(8px + env(safe-area-inset-bottom));
		left: 12px;
	}
	.board-wrap--fs .fs-player .side-name {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.board-wrap--fs .fs-btn {
		position: absolute;
		bottom: calc(8px + env(safe-area-inset-bottom));
		right: calc(8px + env(safe-area-inset-right));
		left: auto;
		transform: none;
		margin: 0;
	}
	/* Below ~560px the controls cannot fit ⏮◀▶⏭ plus Offer draw plus Resign on one
	   line and wrap to two, so the bottom band has to be deeper. Narrow screens are
	   overwhelmingly tall ones, where the board is width-bound and a bigger reserve
	   costs nothing; it only bites on a narrow AND short window, which is exactly
	   the case that was overlapping. */
	/* phones: native-app chrome — slim frame so the board (and its pieces) gets
	   the width, and flat compact player rows instead of floating cards */
	@media (max-width: 560px) {
		.board {
			border-width: 2px;
			border-radius: 8px;
		}
		.board::after {
			border-radius: 6px;
		}
		.chess-player {
			margin-block: 6px;
			padding: 4px 8px 4px 4px;
			gap: 10px;
			background: none;
			box-shadow: none;
		}
		.chess-player--turn {
			background: color-mix(in srgb, var(--accent) 12%, transparent);
			box-shadow: inset 3px 0 0 var(--accent);
		}
	}
	@media (max-width: 560px) {
		.board-wrap--fs {
			--fs-bottom: 158px;
		}
	}
	/* Status sits under the top clock strip; controls sit above the bottom one.
	   Out of flow, so they anchor to the padding box and the board's asymmetric
	   padding lifts it clear of them without dragging them along. */
	.board-wrap--fs .fs-status {
		position: absolute;
		top: calc(40px + env(safe-area-inset-top));
		left: 12px;
		right: 12px;
		text-align: center;
	}
	/* the snippets carry their own bottom margins for the card layout — pointless
	   here and they push the text off-centre in the band */
	.board-wrap--fs .fs-status :global(p) {
		margin: 0;
	}
	.board-wrap--fs .fs-controls {
		position: absolute;
		bottom: calc(46px + env(safe-area-inset-bottom));
		left: 8px;
		right: 8px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 8px;
	}
	.board-wrap--fs .fs-controls :global(.review),
	.board-wrap--fs .fs-controls :global(.hint) {
		margin-top: 0;
	}
	/* A draw offer is a question that needs answering, so it goes centre-screen over
	   the board rather than into a corner. */
	.board-wrap--fs .fs-draw {
		position: absolute;
		left: 12px;
		right: 12px;
		bottom: calc(50% - 24px);
	}
	.board-wrap--fs .fs-draw :global(.draw-offer),
	.board-wrap--fs .fs-draw :global(p) {
		margin: 0;
		justify-content: center;
		text-align: center;
		box-shadow: var(--shadow-lg);
	}
	.board-wrap--fs .board {
		flex: 0 1 auto;
		/* fill the viewport edge-to-edge; --fs-reserve keeps the board clear of the
		   pinned clock strips. On a tall phone width wins → board = full 100vw. */
		width: min(100%, calc(100svh - var(--fs-reserve)));
		max-width: min(100%, calc(100svh - var(--fs-reserve)));
		max-height: calc(100svh - var(--fs-reserve));
		border: none;
		border-radius: 0;
	}
	/* square colours come from the chosen board theme (--sq-l / --sq-d, set on
	   .board), with a fallback so the board is never unstyled */
	.sq {
		position: relative;
		aspect-ratio: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		/* faint top-lit gradient off the theme colour for gentle depth — no radius,
		   squares still tile as one continuous surface */
		background: linear-gradient(
			160deg,
			color-mix(in srgb, var(--sq-l, #ebecd0) 90%, #fff),
			var(--sq-l, #ebecd0)
		);
		border: none;
		cursor: pointer;
		padding: 0;
		perspective: 460px; /* gives the hover tilt its depth */
	}
	/* own pieces are draggable: no page scroll / zoom while a finger holds one */
	.sq--mine {
		touch-action: none;
	}
	.sq--dark {
		background: linear-gradient(
			160deg,
			color-mix(in srgb, var(--sq-d, #779556) 88%, #fff),
			color-mix(in srgb, var(--sq-d, #779556) 97%, #000)
		);
	}
	/* hover tilt layers — see tiltMove()/tiltLeave() in the script */
	.lift {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		transform-style: preserve-3d;
		will-change: transform;
		pointer-events: none;
	}
	.contact {
		position: absolute;
		left: 50%;
		bottom: 6%;
		width: 56%;
		height: 9%;
		transform: translateX(-50%);
		pointer-events: none;
		filter: blur(2px);
		background: radial-gradient(closest-side, rgba(0, 0, 0, 0.5), transparent);
		transition:
			transform 0.5s cubic-bezier(0.22, 0.61, 0.36, 1),
			opacity 0.2s ease,
			width 0.2s ease;
	}
	.sheen {
		position: absolute;
		inset: 16% 22%;
		border-radius: 50%;
		opacity: 0;
		mix-blend-mode: screen;
		pointer-events: none;
		transition: opacity 0.25s;
		/* glossy specular that appears as the piece lifts on hover */
		background: radial-gradient(circle at 42% 30%, rgba(255, 255, 255, 0.6), transparent 62%);
	}
	/* soft pool of light under the cursor's piece */
	.glow {
		position: absolute;
		inset: 0;
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.25s ease;
		background: radial-gradient(circle at 50% 42%, rgba(255, 255, 255, 0.5), transparent 68%);
	}
	/* transient copy of a taken piece, receding under the incoming mover */
	.capture-ghost {
		position: absolute;
		inset: -5%;
		width: 110%;
		height: 110%;
		pointer-events: none;
		z-index: 1;
		filter: drop-shadow(0 3px 4px rgba(0, 0, 0, 0.34));
	}
	.piece {
		/* 118% so the glyph (SVGs carry transparent padding) fills the square edge-
		   to-edge like chess.com; overflow is transparent, centred by .lift */
		width: 118%;
		height: 118%;
		pointer-events: none;
		user-select: none;
		transform: translateZ(14px); /* lifts the piece off the square for parallax */
		filter: drop-shadow(0 3px 4px rgba(0, 0, 0, 0.34)) drop-shadow(0 0 1px rgba(0, 0, 0, 0.55));
		transition:
			transform 0.22s cubic-bezier(0.22, 0.61, 0.36, 1),
			filter 0.22s ease;
	}

	/* Hover: the piece zooms and lifts off the board, its shadow drops away and
	   widens as if it rose. Mouse only — a touch device has no hover to leave. */
	@media (hover: hover) and (pointer: fine) {
		.sq--occupied:hover {
			z-index: 3; /* the zoomed piece overlaps its neighbours */
		}
		.sq--occupied:hover .piece {
			transform: translateZ(42px) scale(1.22);
			filter: drop-shadow(0 14px 18px rgba(0, 0, 0, 0.5)) drop-shadow(0 3px 4px rgba(0, 0, 0, 0.3));
		}
		.sq--occupied:hover .glow {
			opacity: 1;
		}
		.sq--occupied:hover .sheen {
			opacity: 0.85;
		}
		.sq--occupied:hover .contact {
			opacity: 0.45;
			width: 66%;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.piece,
		.contact,
		.glow,
		.sheen {
			transition: none;
		}
		.sq--occupied:hover .piece {
			transform: translateZ(14px) scale(1.12);
		}
	}
	/* Highlights sit OVER the theme square colour (glassy) rather than replacing it,
	   so the board palette always shows through. */
	.sq--sel {
		box-shadow:
			inset 0 0 0 100px color-mix(in srgb, var(--accent) 26%, transparent),
			inset 0 0 0 3px color-mix(in srgb, var(--accent) 80%, #fff);
	}
	/* last move played — soft warm wash over the from/to squares */
	.sq--last {
		box-shadow: inset 0 0 0 100px color-mix(in srgb, var(--accent-2, #ffcc33) 22%, transparent);
	}
	/* selection wins over last-move when both land on one square */
	.sq--last.sq--sel {
		box-shadow:
			inset 0 0 0 100px color-mix(in srgb, var(--accent-2, #ffcc33) 18%, transparent),
			inset 0 0 0 4px color-mix(in srgb, var(--accent) 88%, #fff);
	}
	/* review: the move you actually played — blue, so it never reads as advice.
	   Listed before .sq--best so that when the played move WAS the best (same
	   squares), the green wins and it reads as the good move it was. */
	.sq--played {
		box-shadow:
			inset 0 0 0 100px color-mix(in srgb, #3b82f6 22%, transparent),
			inset 0 0 0 4px color-mix(in srgb, #3b82f6 80%, #fff);
	}
	/* engine suggestion — deliberately green, so it reads as "advice" and never
	   collides with the accent (selection/legal moves) or accent-2 (last move) */
	.sq--best {
		box-shadow:
			inset 0 0 0 100px color-mix(in srgb, #22c55e 20%, transparent),
			inset 0 0 0 4px color-mix(in srgb, #22c55e 80%, #fff);
	}
	/* your own selection still wins — you are the one moving, the engine only advises */
	.sq--best.sq--sel {
		box-shadow:
			inset 0 0 0 100px color-mix(in srgb, #22c55e 20%, transparent),
			inset 0 0 0 4px color-mix(in srgb, var(--accent) 88%, #fff);
	}
	/* legal move onto an empty square — a tidy accent dot */
	.sq--hint:not(:has(.piece))::after {
		content: '';
		width: 30%;
		height: 30%;
		border-radius: 50%;
		background: color-mix(in srgb, var(--accent) 55%, rgba(0, 0, 0, 0.45));
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
	}
	/* legal capture — a ring hugging the target piece (chess.com style) */
	.sq--hint.sq--occupied {
		box-shadow: inset 0 0 0 6px color-mix(in srgb, var(--accent) 45%, transparent);
	}

	/* chunky, native-feeling square states */
	.board-wrap--fs .board::after {
		border-radius: 0;
	}
	.sq:active .lift {
		scale: 0.94;
	}
	.sq--sel .lift {
		animation: chess-pick 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	@keyframes chess-pick {
		50% {
			scale: 1.12;
		}
	}
	.sq--hint:not(:has(.piece))::after {
		animation: chess-dot 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	@keyframes chess-dot {
		from {
			scale: 0.3;
			opacity: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sq--sel .lift,
		.sq--hint:not(:has(.piece))::after {
			animation: none;
		}
		.sq:active .lift {
			scale: none;
		}
	}

	/* status: a centred pill under my bar */
	.status-row {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
	}
	.status-row > :global(p) {
		margin: 0 !important;
	}
	.status-row > :global(p.muted) {
		padding: 6px 14px;
		border-radius: 999px;
		font-size: 0.85rem;
		font-weight: 600;
		background: color-mix(in srgb, var(--surface-2) 70%, transparent);
		box-shadow: inset 0 1px 0 color-mix(in srgb, var(--text) 6%, transparent);
	}

	/* history scrubber: a segmented pill of round transport keys */
	.review {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-wrap: wrap; /* the play toggle makes six controls — wrap on narrow phones */
		gap: 4px;
		margin-top: 10px;
	}
	.chess-card > .review {
		align-self: center;
		padding: 4px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--surface) 80%, transparent);
		box-shadow: inset 0 1px 0 color-mix(in srgb, var(--text) 6%, transparent), var(--shadow-sm);
	}
	.chess-card > .review > :global(.btn) {
		min-width: 44px;
		min-height: 44px;
		padding: 0 10px;
		border-radius: 999px;
		border-color: transparent;
		box-shadow: none;
		color: var(--text);
	}
	.chess-card > .review > :global(.btn:not(:disabled):hover) {
		background: var(--surface-2);
	}
	.chess-card > .review > :global(.btn:disabled) {
		opacity: 0.3;
	}
	.chess-card > .review > :global(.btn:not(:disabled):active) {
		transform: scale(0.9);
	}
	.review-play {
		white-space: nowrap;
	}
	.chess-card > .review > .review-play {
		padding: 0 14px;
		background: var(--surface-2);
	}
	.review-pos {
		font-size: 0.8rem;
		color: var(--text-dim);
		font-variant-numeric: tabular-nums;
		min-width: 68px;
		text-align: center;
		font-weight: 600;
	}
	/* post-game review verdict for the move played from the viewed position */
	.review-info {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
		padding: 8px 12px;
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--surface) 80%, transparent);
		font-size: 0.85rem;
		color: var(--text-dim);
		animation: kid-pop 0.3s ease-out;
	}
	.review-info .tag {
		font-weight: 800;
		padding: 2px 10px;
		border-radius: 999px;
		color: #fff;
		background: var(--text-dim);
		box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.2);
	}
	.review-info[data-tag='Best'] .tag,
	.review-info[data-tag='Good'] .tag {
		background: #22c55e;
	}
	.review-info[data-tag='Inaccuracy'] .tag {
		background: #eab308;
	}
	.review-info[data-tag='Mistake'] .tag {
		background: #f97316;
	}
	.review-info[data-tag='Blunder'] .tag {
		background: #ef4444;
	}
	/* match the on-board colours: played = blue, best = green */
	.review-info .played b {
		color: #3b82f6;
	}
	.review-info .better b {
		color: #22c55e;
	}
	.hint {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		margin-top: 10px;
	}
	.hint-san {
		font-size: 0.8rem;
		color: var(--text-dim);
	}
	.hint-san b {
		color: #22c55e; /* matches the board highlight */
		font-variant-numeric: tabular-nums;
	}
	.draw-offer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 12px;
		padding: 10px 14px;
		border-radius: var(--radius-sm);
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		border: 1px solid var(--accent);
		box-shadow: 0 6px 20px -8px color-mix(in srgb, var(--accent) 60%, transparent);
		animation: kid-pop 0.3s ease-out;
	}
	.draw-actions {
		display: flex;
		gap: 6px;
	}

	/* bottom toolbar: round icon keys with tiny labels, like a native tab row */
	.game-actions {
		display: flex;
		justify-content: space-around;
		align-items: flex-start;
		gap: 4px;
		margin-top: 14px;
		padding: 8px 6px;
		border-radius: 22px;
		background: linear-gradient(180deg, color-mix(in srgb, var(--surface-2) 75%, transparent), color-mix(in srgb, var(--surface) 75%, transparent));
		box-shadow: inset 0 1px 0 color-mix(in srgb, var(--text) 7%, transparent), var(--shadow-sm);
	}
	.game-actions > .tb {
		flex-direction: column;
		gap: 4px;
		flex: 1 1 0;
		min-width: 56px;
		max-width: 92px;
		min-height: 0;
		padding: 0;
		border: none;
		background: none;
		box-shadow: none;
		color: var(--text-dim);
	}
	.game-actions > .tb .tb-ic {
		display: grid;
		place-items: center;
		width: 46px;
		height: 46px;
		border-radius: 50%;
		font-size: 1.25rem;
		line-height: 1;
		background: linear-gradient(180deg, color-mix(in srgb, var(--text) 9%, var(--surface-2)), var(--surface-2));
		box-shadow:
			inset 0 1px 0 color-mix(in srgb, var(--text) 14%, transparent),
			inset 0 -4px 0 rgba(0, 0, 0, 0.22),
			0 3px 8px -2px rgba(0, 0, 0, 0.45);
		transition: transform 0.12s ease, box-shadow 0.12s ease;
	}
	.game-actions > .tb .tb-lbl {
		font-size: 0.7rem;
		font-weight: 600;
		letter-spacing: 0.01em;
	}
	.game-actions > .tb:not(:disabled):active {
		transform: none;
	}
	.game-actions > .tb:not(:disabled):active .tb-ic {
		transform: scale(0.9) translateY(2px);
		box-shadow:
			inset 0 1px 0 color-mix(in srgb, var(--text) 10%, transparent),
			inset 0 -1px 0 rgba(0, 0, 0, 0.22);
	}
	.game-actions > .tb--on .tb-ic {
		background: linear-gradient(180deg, color-mix(in srgb, var(--accent) 80%, #fff), var(--accent));
	}
	.game-actions > .tb--on {
		color: var(--text);
	}
	.game-actions > .btn--danger {
		color: var(--red);
	}
	.game-actions > .btn--danger .tb-ic {
		color: var(--red);
		background: linear-gradient(180deg, color-mix(in srgb, var(--red) 22%, var(--surface-2)), color-mix(in srgb, var(--red) 10%, var(--surface-2)));
	}
	@media (prefers-reduced-motion: reduce) {
		.game-actions > .tb .tb-ic {
			transition: none;
		}
		.review-info,
		.draw-offer {
			animation: none;
		}
	}

	/* theme picker styling lives in ThemePicker.svelte, shared by all boards */
	.moves {
		margin-top: 12px;
		padding: 8px 12px;
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--surface) 70%, transparent);
		font-size: 0.8rem;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		overflow-x: auto;
		scrollbar-width: none;
	}
</style>
