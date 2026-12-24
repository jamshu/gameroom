<script>
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { user } from '$lib/stores/auth.js';
	import { api } from '$lib/api.js';
	import { GAMES, SOLO_GAMES, gameLabel, gameById } from '$lib/games.js';
	import GameCover from '$lib/components/GameCover.svelte';
	import UserPicker from '$lib/components/UserPicker.svelte';

	/** Focus the node on mount — fires each time the create form opens. */
	function autofocus(node) {
		node.focus();
	}

	let myRooms = $state([]);
	let q = $state('');
	let error = $state('');
	let creating = $state(false);

	// create form
	let showCreate = $state(false);
	let name = $state('');
	let gameType = $state('thief_finder');
	let maxPlayers = $state(8);
	let drawsTotal = $state(5);
	// private rooms: only the people on this list see the room at all, and they
	// walk straight in rather than waiting for approval
	let isPrivate = $state(false);
	let guests = $state([]); // [{ uid, name }]

	async function loadMine() {
		try {
			const d = await api('/api/rooms/mine');
			myRooms = d.rooms;
		} catch (e) {
			error = e.message;
		}
	}

	/* ---- browse ------------------------------------------------------------
	   Odoo Online rate-limits per IP and the whole app shares that budget, so
	   search-as-you-type must NOT be one request per keystroke. We cache a page
	   of recent rooms on load and filter it in memory; the server is only asked
	   when the local set can't answer (the room is older than the cached page).
	*/
	const PAGE = 30; // cached for local filtering
	const SHOWN = 10; // rendered before "Show more"

	let cached = $state([]); // the last server page
	let serverHits = $state(null); // set only when we fall back to the server
	let showAll = $state(false);
	let searching = $state(false);
	let debounce = null;
	let seq = 0; // guards against out-of-order responses

	const filterLocal = (rooms) => {
		const needle = q.trim().toLowerCase();
		if (!needle) return rooms;
		return rooms.filter(
			(r) =>
				r.name?.toLowerCase().includes(needle) || r.hostName?.toLowerCase().includes(needle)
		);
	};

	// server hits are already filtered; local ones still need it applied
	const visible = $derived(serverHits ? serverHits : filterLocal(cached));
	const shown = $derived(showAll ? visible : visible.slice(0, SHOWN));

	async function loadRooms(params = '') {
		const mine = ++seq;
		try {
			const d = await api(`/api/rooms?limit=${PAGE}${params}`);
			if (mine !== seq) return null; // a newer request already answered
			return d.rooms;
		} catch (e2) {
			if (mine === seq) error = e2.message;
			return null;
		}
	}

	/** Only called when in-memory filtering came up empty. */
	async function serverSearch() {
		searching = true;
		const params = `&q=${encodeURIComponent(q.trim())}`;
		const rooms = await loadRooms(params);
		if (rooms) serverHits = rooms;
		searching = false;
	}

	let refreshing = $state(false);

	/** Re-pull the recent-rooms page so a room created on another device (or by
	 *  someone else just now) shows up without having to search for it. Drops any
	 *  active search so the fresh list is what's on screen. */
	async function refresh() {
		if (refreshing) return;
		refreshing = true;
		error = '';
		serverHits = null;
		showAll = false;
		try {
			const [rooms] = await Promise.all([loadRooms(), $user !== null ? loadMine() : null]);
			if (rooms) cached = rooms;
		} finally {
			refreshing = false;
		}
	}

	/** Typing filters locally for free; the server is a last resort. */
	function onQueryInput() {
		serverHits = null; // back to the local view
		showAll = false;
		clearTimeout(debounce);
		const needle = q.trim();
		if (needle.length < 2) return;
		if (filterLocal(cached).length > 0) return; // local set answered it
		debounce = setTimeout(serverSearch, 400);
	}

	async function search(e) {
		e?.preventDefault();
		clearTimeout(debounce);
		if (!q.trim()) {
			serverHits = null;
			return;
		}
		await serverSearch();
	}

	async function createRoom(e) {
		e.preventDefault();
		creating = true;
		error = '';
		try {
			const d = await api('/api/rooms', {
				method: 'POST',
				body: {
					name, gameType, maxPlayers, drawsTotal,
					visibility: isPrivate ? 'private' : 'public',
					// the server adds us to our own list; sending it would be harmless
					allowedUids: isPrivate ? guests.map((u) => u.uid) : []
				}
			});
			goto(`/room/${d.roomId}`);
		} catch (e2) {
			error = e2.message;
			creating = false;
		}
	}

	async function joinRoom(id) {
		try {
			await api(`/api/rooms/${id}/join`, { method: 'POST' });
			goto(`/room/${id}`);
		} catch (e2) {
			error = e2.message;
		}
	}

	const kidGames = SOLO_GAMES.filter((g) => g.kids);
	const moreGames = SOLO_GAMES.filter((g) => !g.kids);
	const firstName = $derived(($user?.name || '').split(' ')[0]);

	// set when a room ejected us (removed by the host, or the room is gone)
	let notice = $state('');

	onMount(async () => {
		if ($user !== null) loadMine();
		// one call; everything typed after this filters against it in memory
		const rooms = await loadRooms();
		if (rooms) cached = rooms;
		const params = new URLSearchParams(location.search);
		// /?new=<game> — the solo kid pages' "Play with friends" opens the sheet preset
		const preset = params.get('new');
		if (preset && GAMES.some((g) => g.id === preset)) {
			gameType = preset;
			showCreate = true;
			history.replaceState(null, '', location.pathname);
		}
		const left = params.get('left');
		if (left) {
			notice = left;
			history.replaceState(null, '', location.pathname); // don't survive a refresh
		}
	});
</script>

<div class="fade-in home">
	<section class="hero">
		<p class="hello">Hi{firstName ? `, ${firstName}` : ''} 👋</p>
		<h1 class="hero-title">What are we playing?</h1>
		<form onsubmit={search} class="search">
			<span class="search-icon" aria-hidden="true">🔍</span>
			<input
				class="search-input"
				type="search"
				placeholder="Search rooms or hosts"
				aria-label="Search rooms or hosts"
				bind:value={q}
				oninput={onQueryInput}
			/>
			<button
				type="button"
				class="icon-btn"
				onclick={refresh}
				disabled={refreshing || searching}
				title="Refresh the room list"
				aria-label="Refresh the room list"
			>
				<span class:spin={refreshing || searching}>↻</span>
			</button>
		</form>
	</section>

	<!-- Kids corner: big swipeable cards. Solo play is local-only and works
	     offline, so these always open instantly. -->
	<section class="shelf">
		<div class="shelf-head">
			<h2 class="shelf-title">🧸 Kids corner</h2>
			<span class="shelf-sub">Swipe →</span>
		</div>
		<div class="carousel">
			{#each kidGames as g, i (g.id)}
				<a class="big-card" href={`/solo/${g.id}`} style="--fade-delay:{i * 60}ms">
					<GameCover id={g.id} emoji={g.emoji} size="lg" />
					<span class="big-label">{g.label}</span>
					<span class="big-blurb">{g.blurb}</span>
				</a>
			{/each}
		</div>
	</section>

	<section class="shelf">
		<div class="shelf-head">
			<h2 class="shelf-title">🎮 Play solo</h2>
			<span class="shelf-sub">No waiting</span>
		</div>
		<div class="grid">
			{#each moreGames as g (g.id)}
				<a class="tile" href={`/solo/${g.id}`}>
					<GameCover id={g.id} emoji={g.emoji} />
					<span class="tile-label">{g.label}</span>
					<span class="tile-blurb">{g.blurb}</span>
				</a>
			{/each}
		</div>
	</section>

	{#if notice}<p class="chip chip--amber notice">{notice}</p>{/if}
	{#if error}<p class="error-text">{error}</p>{/if}

	{#if myRooms.length}
		<section class="shelf">
			<div class="shelf-head"><h2 class="shelf-title">⭐ My rooms</h2></div>
			<div class="list">
				{#each myRooms as r (r.id)}
					<a class="row" href={`/room/${r.id}`}>
						<span class="thumb"><GameCover id={r.gameType} emoji={gameById(r.gameType).emoji} size="sm" /></span>
						<span class="row-meta">
							<strong class="row-name">{r.name}</strong>
							<span class="row-sub">
								{gameById(r.gameType).label} · {r.status}
								{#if r.visibility === 'private'} · 🔒 private{/if}
							</span>
							{#if r.myStatus === 'pending'}<span class="chip chip--amber row-chip">awaiting approval</span>{/if}
						</span>
						<span class="chev" aria-hidden="true">›</span>
					</a>
				{/each}
			</div>
		</section>
	{/if}

	<section class="shelf">
		<div class="shelf-head">
			<h2 class="shelf-title">🏠 {q ? 'Matching rooms' : 'Live rooms'}</h2>
		</div>
		{#if visible.length === 0}
			<div class="empty">
				{#if searching}Searching…
				{:else if q}No rooms match that — try a different search.
				{:else}No open rooms yet — tap <strong>＋</strong> to create the first one.{/if}
			</div>
		{/if}
		<div class="list">
			{#each shown as r (r.id)}
				<div class="row">
					<span class="thumb"><GameCover id={r.gameType} emoji={gameById(r.gameType).emoji} size="sm" /></span>
					<span class="row-meta">
						<strong class="row-name">{r.name}</strong>
						<span class="row-sub">
							{gameById(r.gameType).label} · {r.hostName}
							{#if r.visibility === 'private'} · 🔒 private{/if}
						</span>
					</span>
					<button class="btn btn--sm btn--primary" onclick={() => joinRoom(r.id)}>Join</button>
				</div>
			{/each}
		</div>
		{#if !showAll && visible.length > SHOWN}
			<button class="btn btn--ghost show-more" onclick={() => (showAll = true)}>
				Show {visible.length - SHOWN} more
			</button>
		{/if}
	</section>

	<div class="spacer" aria-hidden="true"></div>
	<footer class="credit">
		<p class="credit-line">Created and maintained by <span class="credit-name">Jamshid.K</span></p>
		<p class="credit-sub">
			For any support contact <a href="mailto:jamshu.mkd@gmail.com">jamshu.mkd@gmail.com</a>
		</p>
	</footer>
</div>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (showCreate = false)} />

<button class="fab" onclick={() => (showCreate = true)} aria-label="New room">＋</button>

{#if showCreate}
	<div class="sheet-backdrop" role="presentation" onclick={() => (showCreate = false)}></div>
	<div class="sheet" role="dialog" aria-modal="true" aria-label="New room" tabindex="-1">
		<div class="sheet-grip" aria-hidden="true"></div>
		<div class="sheet-head">
			<h2>New room</h2>
			<button type="button" class="icon-btn" onclick={() => (showCreate = false)} aria-label="Close">✕</button>
		</div>
		<form class="create-form" onsubmit={createRoom}>
			<label class="label" for="rname">Room name</label>
			<input id="rname" class="input" bind:value={name} required maxlength="60" use:autofocus />
			<span class="label">Game</span>
			<div class="pick-grid" role="radiogroup" aria-label="Game">
				{#each GAMES as g (g.id)}
					<button
						type="button"
						class="pick"
						class:pick--on={gameType === g.id}
						role="radio"
						aria-checked={gameType === g.id}
						onclick={() => (gameType = g.id)}
					>
						<GameCover id={g.id} emoji={g.emoji} size="sm" />
						<span class="pick-label">{g.label}</span>
					</button>
				{/each}
			</div>
			<p class="muted needs">{gameById(gameType).label}: {gameById(gameType).needs}</p>
			{#if gameType === 'thief_finder'}
				<label class="label" for="rdraws">Number of draws</label>
				<select id="rdraws" class="select" bind:value={drawsTotal}>
					<option value={5}>5 draws</option>
					<option value={10}>10 draws</option>
				</select>
				<label class="label" for="rmax">Max players</label>
				<input id="rmax" class="input" type="number" min="3" max="12" bind:value={maxPlayers} />
			{/if}

			<label class="private-toggle">
				<input type="checkbox" bind:checked={isPrivate} />
				<span>🔒 Private room</span>
			</label>
			{#if isPrivate}
				<p class="muted" style="margin:0 2px 6px;">
					Only the people you add here will see this room, and they join without
					waiting for your approval.
				</p>
				<UserPicker
					selected={guests}
					onpick={(u) => (guests = [...guests, u])}
					onremove={(u) => (guests = guests.filter((g) => g.uid !== u.uid))}
				/>
			{/if}

			<button class="btn btn--primary create-btn" disabled={creating}>
				{creating ? 'Creating…' : 'Create room'}
			</button>
		</form>
	</div>
{/if}

<style>
	.home {
		display: flex;
		flex-direction: column;
		flex: 1;
	}
	.spacer {
		flex: 1 1 auto;
	}
	.notice {
		display: inline-block;
		margin: 0 0 14px;
	}

	/* ── hero ── */
	.hero {
		margin: 4px 0 22px;
	}
	.hello {
		margin: 0;
		color: var(--text-dim);
		font-family: var(--font-display);
		font-weight: 500;
		font-size: 1rem;
	}
	.hero-title {
		font-size: clamp(1.7rem, 6vw, 2.3rem);
		font-weight: 700;
		line-height: 1.1;
		margin: 2px 0 16px;
	}
	.search {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 6px 6px 16px;
		border-radius: 999px;
		background: var(--surface);
		border: 2px solid var(--border);
		box-shadow: var(--shadow-sm);
	}
	.search:focus-within {
		border-color: var(--accent);
	}
	.search-icon {
		font-size: 1rem;
		opacity: 0.7;
	}
	.search-input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		color: var(--text);
		font: inherit;
		font-size: 16px; /* no iOS focus-zoom */
		padding: 10px 0;
		outline: none;
	}
	.icon-btn {
		width: 44px;
		height: 44px;
		flex-shrink: 0;
		display: grid;
		place-items: center;
		border-radius: 999px;
		background: var(--surface-2);
		font-size: 1.15rem;
		color: var(--text);
		transition: transform 0.12s ease;
	}
	.icon-btn:active {
		transform: scale(0.9);
	}
	.spin {
		display: inline-block;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	/* ── shelves ── */
	.shelf {
		margin-bottom: 26px;
	}
	.shelf-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		margin: 0 2px 12px;
	}
	.shelf-title {
		font-size: 1.3rem;
		font-weight: 700;
	}
	.shelf-sub {
		font-size: 0.8rem;
		color: var(--text-faint);
		font-family: var(--font-display);
	}

	/* Kids carousel — scroll-snap, bleeds to the screen edge like a native shelf. */
	.carousel {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: min(62vw, 230px);
		gap: 14px;
		overflow-x: auto;
		scroll-snap-type: x mandatory;
		scrollbar-width: none;
		margin: 0 -16px;
		padding: 4px 16px 12px;
		scroll-padding: 0 16px;
	}
	.carousel::-webkit-scrollbar {
		display: none;
	}
	.big-card,
	.tile {
		display: flex;
		flex-direction: column;
		gap: 2px;
		text-decoration: none;
		color: var(--text);
		scroll-snap-align: start;
		-webkit-tap-highlight-color: transparent;
		transition: transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1);
		animation: fade 0.5s cubic-bezier(0.22, 1, 0.36, 1) both;
		animation-delay: var(--fade-delay, 0s);
	}
	.big-card:active,
	.tile:active,
	.row:active,
	.pick:active {
		transform: scale(0.95);
	}
	@media (hover: hover) {
		.big-card:hover,
		.tile:hover {
			transform: translateY(-4px) rotate(-1deg);
		}
	}
	.big-label {
		margin-top: 8px;
		font-family: var(--font-display);
		font-size: 1.15rem;
		font-weight: 700;
	}
	.big-blurb,
	.tile-blurb {
		font-size: 0.82rem;
		color: var(--text-dim);
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 16px 14px;
	}
	@media (min-width: 640px) {
		.grid {
			grid-template-columns: repeat(4, 1fr);
		}
	}
	.tile-label {
		margin-top: 6px;
		font-family: var(--font-display);
		font-size: 1rem;
		font-weight: 700;
	}

	/* ── room list: grouped inset list, iOS-settings style ── */
	.list {
		display: flex;
		flex-direction: column;
		border-radius: var(--radius);
		background: var(--surface);
		border: 2px solid var(--border);
		overflow: hidden;
	}
	.list:empty {
		display: none;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px 14px;
		text-decoration: none;
		color: var(--text);
		-webkit-tap-highlight-color: transparent;
		transition: transform 0.12s ease, background 0.12s ease;
	}
	.row + .row {
		border-top: 1px solid var(--border);
	}
	a.row:active {
		background: var(--surface-2);
	}
	.thumb {
		width: 56px;
		flex-shrink: 0;
	}
	.row-meta {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.row-name {
		font-family: var(--font-display);
		font-weight: 600;
		font-size: 1.02rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.row-sub {
		font-size: 0.82rem;
		color: var(--text-dim);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.row-chip {
		align-self: flex-start;
		margin-top: 4px;
	}
	.chev {
		font-size: 1.6rem;
		color: var(--text-faint);
	}
	.empty {
		padding: 22px;
		text-align: center;
		color: var(--text-dim);
		border: 2px dashed var(--border);
		border-radius: var(--radius);
	}
	.show-more {
		width: 100%;
		margin-top: 10px;
	}

	/* ── floating action button, sits above the bottom tab bar ── */
	.fab {
		position: fixed;
		right: calc(18px + env(safe-area-inset-right, 0px));
		bottom: calc(var(--tabbar-h, 0px) + 18px + env(safe-area-inset-bottom, 0px));
		z-index: 40;
		width: 62px;
		height: 62px;
		border-radius: 22px;
		display: grid;
		place-items: center;
		font-size: 2rem;
		font-weight: 700;
		color: var(--on-accent);
		background: linear-gradient(145deg, color-mix(in srgb, var(--accent) 80%, #fff), var(--accent));
		box-shadow:
			0 5px 0 var(--accent-deep),
			0 14px 30px -6px color-mix(in srgb, var(--accent) 60%, transparent);
		transition: transform 0.12s ease, box-shadow 0.12s ease;
	}
	.fab:active {
		transform: translateY(5px);
		box-shadow: 0 0 0 var(--accent-deep);
	}

	/* ── bottom sheet ── */
	.sheet-backdrop {
		position: fixed;
		inset: 0;
		z-index: 90;
		background: rgba(0, 0, 0, 0.5);
		backdrop-filter: blur(3px);
		animation: fadebg 0.2s ease both;
	}
	.sheet {
		position: fixed;
		left: 50%;
		bottom: 0;
		z-index: 100;
		width: min(100%, 620px);
		max-height: 90dvh;
		overflow-y: auto;
		transform: translateX(-50%);
		padding: 8px 20px calc(24px + env(safe-area-inset-bottom, 0px));
		background: var(--bg-soft);
		border: 2px solid var(--border);
		border-bottom: 0;
		border-radius: 28px 28px 0 0;
		box-shadow: 0 -20px 60px rgba(0, 0, 0, 0.5);
		animation: sheetup 0.32s cubic-bezier(0.22, 1, 0.36, 1) both;
	}
	@keyframes sheetup {
		from {
			transform: translate(-50%, 100%);
		}
		to {
			transform: translate(-50%, 0);
		}
	}
	@keyframes fadebg {
		from {
			opacity: 0;
		}
	}
	.sheet-grip {
		width: 44px;
		height: 5px;
		border-radius: 999px;
		background: var(--border);
		margin: 4px auto 10px;
	}
	.sheet-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.sheet-head h2 {
		font-size: 1.4rem;
		font-weight: 700;
	}
	.pick-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 10px;
	}
	@media (min-width: 520px) {
		.pick-grid {
			grid-template-columns: repeat(5, 1fr);
		}
	}
	.pick {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		padding: 8px 6px 10px;
		border-radius: 20px;
		border: 2px solid transparent;
		background: var(--surface);
		transition: transform 0.15s cubic-bezier(0.34, 1.56, 0.64, 1), border-color 0.15s ease;
	}
	.pick--on {
		border-color: var(--accent);
		background: color-mix(in srgb, var(--accent) 16%, var(--surface));
		transform: translateY(-2px);
	}
	.pick-label {
		font-family: var(--font-display);
		font-size: 0.8rem;
		font-weight: 600;
		text-align: center;
		line-height: 1.15;
	}
	.needs {
		margin: 10px 2px 0;
	}
	.private-toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 16px 2px 6px;
		cursor: pointer;
		font-weight: 500;
		min-height: 44px;
	}
	.create-btn {
		width: 100%;
		margin-top: 16px;
		padding: 15px;
		font-size: 1.05rem;
	}

	/* ── sign-off ── */
	.credit {
		margin: 24px 0 0;
		padding-top: 18px;
		text-align: center;
	}
	.credit::before {
		content: '';
		display: block;
		width: 40px;
		height: 4px;
		margin: 0 auto 12px;
		border-radius: 999px;
		background: linear-gradient(90deg, var(--accent), var(--accent-2));
	}
	.credit-line {
		margin: 0;
		font-family: var(--font-display);
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--text-dim);
	}
	.credit-name {
		color: var(--text);
		font-weight: 700;
	}
	.credit-sub {
		margin: 4px 0 0;
		font-size: 0.64rem;
		color: var(--text-faint);
	}
	.credit-sub a {
		color: var(--accent);
		text-decoration: none;
	}

	@media (prefers-reduced-motion: reduce) {
		.sheet,
		.sheet-backdrop,
		.big-card,
		.tile,
		.spin {
			animation: none;
		}
	}
</style>
