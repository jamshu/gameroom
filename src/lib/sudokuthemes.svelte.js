/**
 * Colour themes for the sudoku board, persisted per device.
 *
 * Same shape and stale-id handling as `createChessTheme` in chessthemes.svelte.js
 * — and for the same reason: a theme is a handful of CSS custom properties
 * spread onto one wrapper element, so switching is a single style write rather
 * than a re-render of 81 cells and 9 keys.
 *
 * `classic` deliberately emits NO properties. The board's CSS already falls back
 * to the app's own `--surface` / `--accent` / `--text` tokens, so the default
 * theme is the absence of an override and keeps following the app's light/dark
 * setting. The other three are fixed palettes that look the same either way,
 * which is the point of picking one.
 */

export const SUDOKU_THEMES = [
	{ id: 'classic', label: 'Classic', swatch: 'var(--surface)', vars: null },
	{
		id: 'paper',
		label: 'Paper',
		swatch: '#ffffff',
		vars: {
			'--sk-surface': '#ffffff',
			'--sk-given': '#1e293b',
			'--sk-entry': '#2563eb',
			'--sk-accent': '#2563eb',
			'--sk-line': '#cbd5e1',
			'--sk-key-bg': '#2563eb',
			'--sk-key-fg': '#ffffff',
			'--sk-key-line': '#1d4ed8'
		}
	},
	{
		id: 'cream',
		label: 'Cream',
		swatch: '#fffaf0',
		vars: {
			'--sk-surface': '#fffaf0',
			'--sk-given': '#4a3728',
			'--sk-entry': '#b45309',
			'--sk-accent': '#d97706',
			'--sk-line': '#e0cdb2',
			'--sk-key-bg': '#d97706',
			'--sk-key-fg': '#fffaf0',
			'--sk-key-line': '#b45309'
		}
	},
	{
		id: 'slate',
		label: 'Slate',
		swatch: '#1e293b',
		vars: {
			'--sk-surface': '#1e293b',
			'--sk-given': '#e2e8f0',
			'--sk-entry': '#38bdf8',
			'--sk-accent': '#38bdf8',
			'--sk-line': '#475569',
			'--sk-key-bg': '#334155',
			'--sk-key-fg': '#e2e8f0',
			'--sk-key-line': '#64748b'
		}
	}
];

const KEY = 'gameroom:sudoku-theme';
const DEFAULT_ID = 'classic';

function load() {
	if (typeof localStorage === 'undefined') return DEFAULT_ID;
	try {
		const raw = localStorage.getItem(KEY) || '';
		// ignore a stale id so a removed theme can't leave the board unstyled
		return SUDOKU_THEMES.some((t) => t.id === raw) ? raw : DEFAULT_ID;
	} catch {
		return DEFAULT_ID;
	}
}

/**
 * Call once during component init. Returns the live selection plus the inline
 * style string to spread onto the board wrapper.
 */
export function createSudokuTheme() {
	let id = $state(load());

	return {
		get id() {
			return id;
		},
		get theme() {
			return SUDOKU_THEMES.find((t) => t.id === id) || SUDOKU_THEMES[0];
		},
		/** inline style for the board wrapper; '' for classic, which uses the app tokens */
		get style() {
			const { vars } = this.theme;
			if (!vars) return '';
			return Object.entries(vars)
				.map(([k, v]) => `${k}:${v}`)
				.join(';');
		},
		set(next) {
			if (!SUDOKU_THEMES.some((t) => t.id === next)) return;
			id = next;
			try {
				localStorage.setItem(KEY, next);
			} catch {
				// private mode / quota — the choice just won't survive a reload
			}
		}
	};
}
