<script>
	import { onMount, onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import Avatar from './Avatar.svelte';
	import { createVoiceMesh, hasMultipleCameras } from '$lib/webrtc.js';
	import { createFullscreen, portal } from '$lib/fullscreen.svelte.js';

	let { store, game, members, myUid } = $props();
	const roomId = $page.params.id;

	// A closed tab / OS back-swipe never runs onDestroy's async leave, so the room
	// keeps us in the call roster and everyone else sees a frozen "connecting" tile.
	// A sendBeacon on pagehide is the only thing that survives the page going away.
	function beaconLeave() {
		navigator.sendBeacon?.(`/api/rooms/${roomId}/voice`, JSON.stringify({ action: 'leave' }));
	}

	let mesh = null;
	let dropSignal = null; // releases the shared signal channel on unmount
	let joined = $state(false);
	let error = $state('');
	let muted = $state(false);
	let camOff = $state(false);
	// Front/back camera. `canFlip` stays false until we've actually seen two
	// cameras, so the button never appears where it could not work.
	let facing = $state('user');
	let canFlip = $state(false);
	let flipping = $state(false);
	let localStream = $state(null);
	let peers = $state([]); // [{ uid, state }] from the mesh
	let streams = $state(new Map()); // uid -> MediaStream

	const nameOf = (uid) => members.find((m) => m.uid === uid)?.name || `#${uid}`;
	const memberUids = $derived(new Set(members.map((m) => m.uid)));
	// The call roster, gated on current membership: a user who left the call or was
	// removed from the room can linger in the raw voice roster for a poll. Both the
	// tiles AND the mesh sync off THIS, so a ghost never gets a frozen tile and the
	// mesh never sits "connecting…" to someone who is gone.
	const callUids = $derived(($store.voice || []).filter((u) => memberUids.has(u)));
	// everyone on the call except me — my tile is separate
	const others = $derived(callUids.filter((u) => u !== myUid));
	const stateOf = (uid) => peers.find((p) => p.uid === uid)?.state;

	// Drop a departed peer's stream so it can't leave a frozen last frame behind
	// (and frees the object if they never come back).
	$effect(() => {
		const live = new Set(others);
		let changed = false;
		for (const uid of streams.keys()) {
			if (!live.has(uid)) {
				streams.delete(uid);
				changed = true;
			}
		}
		if (changed) streams = new Map(streams);
	});

	// Your own preview floats in the corner (PiP) by default so the others get the
	// whole stage — tap it to dock it into the grid, tap again to re-float. Alone in
	// the room there's nobody to give the stage to, so self just fills the grid.
	// Fullscreen always floats self as a small Google-Meet-style PiP so the remote
	// owns the screen; windowed, it floats by default but can dock into the grid.
	let selfDocked = $state(false);
	// 3 people (two remotes) reads best as two full-width halves stacked, with self
	// as a small square below — not a corner PiP over thin side-by-side strips.
	const stacked = $derived(others.length === 2);
	const floating = $derived(others.length > 0 && (fs.isFs || (!selfDocked && !stacked)));
	const selfBelow = $derived(!fs.isFs && stacked && !selfDocked); // small square under the halves
	const selfInGrid = $derived(!floating && !selfBelow); // docked, or alone in the room

	// Split HORIZONTALLY: tiles stack into rows (full-width bands) rather than thin
	// side-by-side columns. Up to 3 tiles = one column of stacked halves/thirds;
	// 4–6 fall back to two columns so the bands don't get too short.
	const gridCount = $derived(others.length + (selfInGrid ? 1 : 0));
	const cols = $derived(gridCount <= 3 ? 1 : 2);

	/** Bind a MediaStream to a <video> without a reactive round trip. */
	function srcObject(node, stream) {
		node.srcObject = stream || null;
		return { update: (s) => (node.srcObject = s || null) };
	}

	onMount(async () => {
		mesh = createVoiceMesh({
			myUid,
			video: true,
			sendSignal: (toUid, kind, data) => store.post('signal', { toUid, kind, data }).catch(() => {}),
			onPeersChange: (p) => (peers = p),
			onStream: (uid, stream) => {
				streams.set(uid, stream);
				streams = new Map(streams);
			}
		});
		// Single-subscriber channel: the room page hides its voice bar for this game
		// type, so nothing else claims it while we are mounted — AND we must hand it
		// back on unmount (see onDestroy). Claiming without releasing is what left the
		// lobby's voice permanently stuck on "connecting…" after a call ended.
		dropSignal = store.onSignal((from, payload) => mesh.handleSignal(from, payload));
		try {
			await mesh.join(); // camera + mic permission, then TURN creds
			localStream = mesh.getLocalStream();
			await store.post('voice', { action: 'join' });
			joined = true;
			mesh.sync(callUids);
			// AFTER join, never before: until permission is granted some browsers
			// report a single placeholder camera, which would hide the button on a
			// phone that has two.
			canFlip = await hasMultipleCameras();
		} catch (e) {
			error = e?.message || 'Could not start your camera';
		}
		window.addEventListener('pagehide', beaconLeave);
	});

	// keep the mesh reconciled — to the MEMBER-gated roster, so it tears down any
	// peer who left the room but lingers in the raw voice roster (no more stuck
	// "connecting…" tile for someone who is gone)
	$effect(() => {
		if (joined && mesh) mesh.sync(callUids);
	});

	onDestroy(() => {
		window.removeEventListener('pagehide', beaconLeave);
		// BEFORE mesh.leave(), and not optional: a left mesh has joined === false, and
		// handleSignal on such a mesh swallows every signal into a buffer that only
		// join() drains — a call that never comes again once this component is gone.
		// Leaving the handler installed therefore black-holes the room's signalling
		// for the rest of the session.
		dropSignal?.();
		dropSignal = null;
		mesh?.leave();
		// beacon, not the async post: an onDestroy fired by navigation gets its
		// fetch cancelled mid-flight, and then the roster keeps the ghost
		beaconLeave();
	});

	function toggleMute() {
		muted = !muted;
		mesh?.setMuted(muted);
	}
	function toggleCam() {
		camOff = !camOff;
		mesh?.setCameraOff(camOff);
	}
	// Front <-> back. The mesh swaps the track into every peer connection without
	// renegotiating, so the call does not drop; all this has to track is which way
	// round we ended up, because that decides whether the self-preview is mirrored.
	async function flipCam() {
		if (flipping || !mesh) return;
		flipping = true;
		error = '';
		try {
			facing = (await mesh.flipCamera()) || facing;
		} catch (e) {
			error = e?.message || 'Could not switch camera';
		} finally {
			flipping = false;
		}
	}
	async function leaveCall() {
		mesh?.leave();
		await store.post('voice', { action: 'leave' }).catch(() => {});
		goto('/');
	}

	let stageEl = $state(null);
	const fs = createFullscreen(() => stageEl);

	// Fullscreen controls: shown on entry, tap the video to hide/show, and they
	// tuck themselves away after a few idle seconds — the video owns the screen.
	let chrome = $state(true);
	let chromeTimer = null;
	function armChrome() {
		clearTimeout(chromeTimer);
		chromeTimer = setTimeout(() => (chrome = false), 4000);
	}
	// pointerdown (capture), not click: iOS Safari fires no click for a tap on a
	// plain div or a <video>, which left hidden controls unreachable — and with
	// them the only way out of fullscreen. Any touch anywhere brings them back.
	let wokeAt = 0;
	function wakeChrome() {
		if (!fs.isFs) return;
		if (!chrome) wokeAt = Date.now();
		chrome = true;
		armChrome();
	}
	// A tap on the bare video (not the one that just revealed them) hides them.
	function hideChromeOnTap(e) {
		if (!fs.isFs || Date.now() - wokeAt < 400 || e.target.closest('button')) return;
		chrome = false;
	}
	$effect(() => {
		if (fs.isFs) {
			chrome = true;
			armChrome();
		} else clearTimeout(chromeTimer);
		return () => clearTimeout(chromeTimer);
	});

	// Ring an absent member's device (web push → opens this room → auto-joins).
	const absent = $derived(members.filter((m) => m.uid !== myUid && !callUids.includes(m.uid)));
	let ringing = $state(new Set());
	async function ring(uid) {
		ringing = new Set(ringing).add(uid);
		try {
			await store.post('call', { toUid: uid });
		} catch (e) {
			error = e?.message || 'Could not ring that user';
		}
		setTimeout(() => {
			const next = new Set(ringing);
			next.delete(uid);
			ringing = next;
		}, 4000);
	}
</script>

<div class="vc" class:vc--fs={fs.isFs}>
	<div class="vc-head">
		<h2 class="vc-title"><span class="live-dot" aria-hidden="true"></span>Video call</h2>
		<span class="vc-count">{callUids.length} on the call</span>
	</div>

	{#if error}
		<p class="error-text">{error} — check camera/mic permissions and reload.</p>
	{/if}

	{#snippet selfInner()}
		<!-- svelte-ignore a11y_media_has_caption -->
		<video
			use:srcObject={localStream}
			autoplay
			playsinline
			muted
			class:off={camOff}
			class:rear={facing === 'environment'}
		></video>
		{#if camOff}
			<div class="tile-avatar"><Avatar uid={myUid} name={nameOf(myUid)} size={floating ? 40 : 64} /></div>
		{/if}
		{#if muted}<span class="tile-muted" aria-hidden="true">🔇</span>{/if}
	{/snippet}

	{#snippet key(icon, label, onclick, opts = {})}
		<button
			type="button"
			class="key"
			class:key--on={opts.on}
			class:key--end={opts.end}
			{onclick}
			disabled={opts.disabled}
			aria-label={label}
			title={label}
		>
			<span class="key-ico" aria-hidden="true">{icon}</span>
			<span class="key-lbl">{label}</span>
		</button>
	{/snippet}

	<div
		class="vc-stage"
		class:vc-stage--fs={fs.isFs}
		class:vc-stage--hide={fs.isFs && !chrome}
		bind:this={stageEl}
		use:portal={fs.isFs}
		onpointerdowncapture={wakeChrome}
	>
		{#if fs.isFs}
			<div class="fs-top">
				<span class="fs-pill"><span class="live-dot" aria-hidden="true"></span>{callUids.length} on the call</span>
			</div>
		{/if}
		<!-- the frame is the video area only: it anchors the floating PiP, so the PiP can
		     never reach the controls below no matter how many rows they wrap into.
		     In fullscreen a tap on the video shows/hides the controls, like a phone call. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div class="vc-frame" onclick={hideChromeOnTap}>
			<div class="vc-grid" style="--cols:{cols}" data-n={gridCount}>
				<!-- self docks in as the first grid tile (always floats in fullscreen) -->
				{#if selfInGrid}
					<button
						class="tile tile--me tile--self"
						aria-label="Your video"
						onclick={() => (selfDocked = !selfDocked)}
					>
						{@render selfInner()}
					</button>
				{/if}

				{#each others as uid (uid)}
					<div class="tile">
						<!-- svelte-ignore a11y_media_has_caption -->
						<video use:srcObject={streams.get(uid)} autoplay playsinline></video>
						{#if !streams.get(uid) || stateOf(uid) !== 'connected'}
							<div class="tile-avatar">
								<span class="ring-pulse"><Avatar uid={uid} name={nameOf(uid)} size={72} /></span>
								<span class="tile-status">{stateOf(uid) === 'failed' ? 'Connection lost' : 'Connecting…'}</span>
							</div>
						{/if}
						<span class="tile-name">{nameOf(uid)}</span>
					</div>
				{/each}
			</div>

			<!-- floating picture-in-picture self preview. Sibling of .vc-grid, never a child:
			     as a grid child it would match the fullscreen `height: 100%` fill rule below. -->
			{#if floating}
				<button
					class="tile tile--me tile--self tile--pip"
					aria-label="Your video"
					onclick={() => (selfDocked = !selfDocked)}
				>
					{@render selfInner()}
				</button>
			{/if}

			<!-- 3-person: self as a small square centred below the two stacked halves -->
			{#if selfBelow}
				<button
					class="tile tile--me tile--self tile--below"
					aria-label="Your video"
					onclick={() => (selfDocked = !selfDocked)}
				>
					{@render selfInner()}
				</button>
			{/if}
		</div>

		<!-- controls live INSIDE the stage so they travel into fullscreen with it -->
		<div class="vc-controls">
			{@render key(muted ? '🔇' : '🎤', muted ? 'Unmute' : 'Mute', toggleMute, { on: muted })}
			{@render key(camOff ? '📷' : '🎥', camOff ? 'Camera on' : 'Camera off', toggleCam, { on: camOff })}
			{#if canFlip}
				{@render key('🔄', flipping ? 'Switching…' : 'Flip', flipCam, { disabled: flipping })}
			{/if}
			{@render key(fs.isFs ? '✕' : '⛶', fs.isFs ? 'Exit' : 'Fullscreen', fs.toggle)}
			{@render key('📞', 'Leave', leaveCall, { end: true })}
		</div>
	</div>

	{#if absent.length}
		<div class="vc-invite">
			<span class="invite-label">Ring to join</span>
			<div class="invite-row">
				{#each absent as m (m.uid)}
					<button class="invitee" disabled={ringing.has(m.uid)} onclick={() => ring(m.uid)}>
						<span class:ring-pulse={ringing.has(m.uid)}><Avatar uid={m.uid} name={m.name} size={44} /></span>
						<span class="invitee-name">{ringing.has(m.uid) ? 'Ringing…' : m.name}</span>
					</button>
				{/each}
			</div>
		</div>
	{/if}
</div>

<style>
	.vc {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.vc-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 0 4px;
	}
	.vc-title {
		margin: 0;
		display: flex;
		align-items: center;
		gap: 10px;
		font-family: var(--font-display);
		font-size: 1.3rem;
	}
	.vc-count {
		padding: 5px 12px;
		border-radius: 999px;
		background: var(--surface);
		border: 1px solid var(--border);
		color: var(--text-dim);
		font-size: 0.85rem;
		font-weight: 600;
	}
	.live-dot {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--green);
		box-shadow: 0 0 0 0 color-mix(in srgb, var(--green) 60%, transparent);
		animation: live 1.8s ease-out infinite;
		flex: none;
	}
	@keyframes live {
		70% { box-shadow: 0 0 0 8px transparent; }
		100% { box-shadow: 0 0 0 0 transparent; }
	}

	/* ---- stage: one dark rounded "screen" holding video + controls ---------- */
	.vc-stage {
		position: relative;
		padding: 8px;
		border-radius: 28px;
		background: linear-gradient(180deg, #14111d, #0b0a10);
		border: 1px solid rgba(255, 255, 255, 0.06);
		box-shadow: var(--shadow-lg), inset 0 1px 0 rgba(255, 255, 255, 0.05);
	}
	/* anchor for the floating PiP self tile — must stay unconditional, or the PiP
	   re-anchors to .vc-stage and starts covering the controls again */
	.vc-frame {
		position: relative;
	}
	.vc-grid {
		display: grid;
		/* --cols comes from the component: 1 / 2 by head-count, so tiles grow as
		   the call shrinks */
		grid-template-columns: repeat(var(--cols, 2), 1fr);
		gap: 6px;
	}
	.tile {
		position: relative;
		aspect-ratio: 4 / 3;
		background: radial-gradient(120% 90% at 50% 30%, #2a2340, #110f18 70%);
		border-radius: 22px;
		overflow: hidden;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	/* stacked grid tiles: a single remote gets a tall, phone-shaped stage; two or
	   three fill a portrait phone as horizontal bands rather than thin columns */
	.vc-grid > .tile {
		aspect-ratio: 16 / 10;
	}
	.vc-grid[data-n='1'] > .tile {
		aspect-ratio: 3 / 4;
		max-height: 62svh;
		width: 100%;
	}
	@media (min-width: 761px) {
		.vc-grid[data-n='1'] > .tile {
			aspect-ratio: 16 / 10;
		}
	}
	/* the self tile is a button (tap to dock/float) — strip the native chrome */
	.tile--self {
		padding: 0;
		border: 2px solid transparent;
		font: inherit;
		color: inherit;
		cursor: pointer;
		width: 100%;
		transition: transform 0.15s ease, border-color 0.15s ease;
	}
	.tile--self:hover {
		border-color: color-mix(in srgb, var(--accent) 60%, transparent);
	}
	.tile--self:active {
		transform: scale(0.97);
	}
	/* 3-person: small square self preview, centred below the two stacked halves */
	.tile--below {
		width: clamp(110px, 30%, 170px);
		aspect-ratio: 1 / 1;
		margin: 6px auto 0;
		border-radius: 20px;
	}
	/* floating picture-in-picture: a small portrait card in the corner */
	.tile--pip {
		position: absolute;
		right: 10px;
		bottom: 10px;
		width: clamp(96px, 27%, 170px);
		aspect-ratio: 3 / 4;
		z-index: 5;
		border-radius: 18px;
		border-color: rgba(255, 255, 255, 0.55);
		box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
		animation: kid-pop 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.tile video {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
		background: transparent;
	}
	.tile--me video {
		transform: scaleX(-1); /* mirror own preview, like every call app */
	}
	/* ...but only for the front camera. Mirroring the REAR camera is just wrong —
	   you'd be shown a flipped version of the scene in front of you. */
	.tile--me video.rear {
		transform: none;
	}
	.tile video.off {
		visibility: hidden;
	}
	.tile-avatar {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 10px;
		color: #d6d0ea;
	}
	.ring-pulse {
		display: inline-flex;
		border-radius: 50%;
		animation: ringpulse 1.6s ease-out infinite;
	}
	@keyframes ringpulse {
		0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 55%, transparent); }
		80%, 100% { box-shadow: 0 0 0 16px transparent; }
	}
	.tile-status {
		font-size: 0.85rem;
		font-weight: 600;
		opacity: 0.8;
	}
	.tile-name,
	.tile-muted {
		position: absolute;
		bottom: 10px;
		padding: 4px 11px;
		border-radius: 999px;
		background: rgba(10, 10, 16, 0.5);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		color: #fff;
		font-size: 0.8rem;
		font-weight: 600;
	}
	.tile-name {
		left: 10px;
	}
	.tile-muted {
		right: 8px;
		bottom: 8px;
		padding: 3px 7px;
		font-size: 0.75rem;
	}

	/* ---- controls: round call keys with tiny labels ---------------------------- */
	.vc-controls {
		display: flex;
		gap: 14px;
		justify-content: center;
		padding: 14px 6px 6px;
		/* keep Leave/Exit above any absolutely-positioned tile, whatever happens */
		position: relative;
		z-index: 6;
	}
	.key {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		padding: 0;
		background: none;
		border: 0;
		color: var(--text-dim);
		font: 600 0.72rem var(--font-body);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}
	.key-ico {
		display: grid;
		place-items: center;
		width: 56px;
		height: 56px;
		border-radius: 50%;
		font-size: 1.45rem;
		background: rgba(255, 255, 255, 0.12);
		backdrop-filter: blur(14px);
		-webkit-backdrop-filter: blur(14px);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.15);
		transition: transform 0.12s ease, background 0.15s ease;
	}
	.key:active .key-ico {
		transform: scale(0.9);
	}
	.key:disabled {
		opacity: 0.5;
	}
	/* "on" = a toggle that's engaged (muted / camera off): white key, like iOS */
	.key--on .key-ico {
		background: #fff;
		color: #111;
	}
	.key--end .key-ico {
		background: linear-gradient(180deg, #ff5a5f, #e5383b);
		box-shadow: 0 6px 18px rgba(229, 56, 59, 0.45);
		transform: rotate(135deg);
	}
	.key--end:active .key-ico {
		transform: rotate(135deg) scale(0.9);
	}
	.key--end .key-lbl {
		color: #ff7b7f;
	}

	/* ---- ring to join: avatar strip --------------------------------------------- */
	.vc-invite {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px 14px;
		border-radius: 22px;
		background: var(--surface);
		border: 1px solid var(--border);
	}
	.invite-label {
		font-size: 0.78rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-faint);
	}
	.invite-row {
		display: flex;
		gap: 14px;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.invitee {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		min-width: 64px;
		padding: 4px 0;
		background: none;
		border: 0;
		color: var(--text);
		font: 600 0.78rem var(--font-body);
		cursor: pointer;
	}
	.invitee:active {
		transform: scale(0.95);
	}
	.invitee:disabled {
		color: var(--green);
		cursor: default;
	}
	.invitee-name {
		max-width: 72px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* ---- fullscreen: portaled to <body>, edge to edge like a phone call --------- */
	.vc-stage--fs {
		position: fixed;
		inset: 0;
		z-index: 1000;
		height: 100dvh;
		padding: 0;
		border: 0;
		border-radius: 0;
		background: #000;
		display: flex;
		flex-direction: column;
	}
	/* the frame carries the flex chain down to the grid — without this the grid is no
	   longer a flex child and its `flex: 1` below does nothing, collapsing the tiles */
	.vc-stage--fs .vc-frame {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.vc-stage--fs .vc-grid {
		flex: 1;
		min-height: 0;
		gap: 2px;
		/* fill the height too, so the video is as big as the screen allows */
		grid-auto-rows: 1fr;
	}
	/* grid tiles fill the screen — but NOT the floating PiP (it's absolute, so
	   height:100% would stretch it to full height). Scope the fill to grid tiles. */
	.vc-stage--fs .vc-grid > .tile {
		aspect-ratio: auto;
		max-height: none;
		height: 100%;
		border-radius: 0;
	}
	.vc-stage--fs .tile-name {
		bottom: auto;
		top: calc(env(safe-area-inset-top) + 56px);
	}
	/* top + bottom overlays float over the video on a soft scrim */
	.fs-top {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		z-index: 6;
		display: flex;
		justify-content: center;
		padding: calc(env(safe-area-inset-top) + 12px) 16px 24px;
		background: linear-gradient(180deg, rgba(0, 0, 0, 0.55), transparent);
		pointer-events: none;
		transition: opacity 0.25s ease, transform 0.25s ease;
	}
	.fs-pill {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 14px;
		border-radius: 999px;
		background: rgba(20, 20, 28, 0.55);
		backdrop-filter: blur(14px);
		-webkit-backdrop-filter: blur(14px);
		color: #fff;
		font-size: 0.85rem;
		font-weight: 600;
	}
	.vc-stage--fs .vc-controls {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		gap: 18px;
		padding: 36px 12px calc(env(safe-area-inset-bottom) + 18px);
		background: linear-gradient(0deg, rgba(0, 0, 0, 0.65), transparent);
		transition: opacity 0.25s ease, transform 0.25s ease;
	}
	.vc-stage--fs .key {
		color: #fff;
	}
	.vc-stage--fs .key-ico {
		width: 60px;
		height: 60px;
	}
	/* tucked away: controls slide off, the PiP moves down into the freed space */
	.vc-stage--hide .vc-controls {
		opacity: 0;
		transform: translateY(30px);
		pointer-events: none;
	}
	.vc-stage--hide .fs-top {
		opacity: 0;
		transform: translateY(-20px);
	}
	.vc-stage--fs .tile--pip {
		width: clamp(100px, 28vw, 190px);
		height: auto;
		right: 14px;
		bottom: calc(env(safe-area-inset-bottom) + 130px); /* clear of the key row */
		transition: bottom 0.25s ease;
	}
	.vc-stage--hide .tile--pip {
		bottom: calc(env(safe-area-inset-bottom) + 18px);
	}
	@media (prefers-reduced-motion: reduce) {
		.live-dot,
		.ring-pulse,
		.tile--pip {
			animation: none;
		}
	}
</style>
