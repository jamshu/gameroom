// A requestAnimationFrame loop on a DPR-sharp canvas that tracks its CSS size.
// frame(ctx, w, h, dt) works in CSS pixels; dt is clamped so a backgrounded tab
// doesn't teleport everything on return. Returns a stop function.
export function canvasLoop(canvas, frame) {
	const ctx = canvas.getContext('2d');
	let w = 0;
	let h = 0;
	const fit = () => {
		const r = canvas.getBoundingClientRect();
		const d = Math.min(2, window.devicePixelRatio || 1);
		w = r.width;
		h = r.height;
		canvas.width = Math.round(w * d);
		canvas.height = Math.round(h * d);
		ctx.setTransform(d, 0, 0, d, 0, 0);
	};
	const ro = new ResizeObserver(fit);
	ro.observe(canvas);
	fit();
	let last = performance.now();
	let raf = requestAnimationFrame(function step(t) {
		const dt = Math.min(0.05, (t - last) / 1000);
		last = t;
		if (w && h) frame(ctx, w, h, dt, t / 1000);
		raf = requestAnimationFrame(step);
	});
	return () => {
		cancelAnimationFrame(raf);
		ro.disconnect();
	};
}
