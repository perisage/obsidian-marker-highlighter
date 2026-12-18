export const DEFAULT_SAVE_DEBOUNCE_MS = 250;

export interface SaveTimers {
	setTimeout(callback: () => void, delayMs: number): number;
	clearTimeout(handle: number): void;
}

const WINDOW_TIMERS: SaveTimers = {
	setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
	clearTimeout: (handle) => window.clearTimeout(handle),
};

/**
 * Coalesces rapid setting changes into a single deferred write while keeping
 * explicit flushes serialized. A failed write never blocks later writes.
 */
export class DebouncedSaver {
	private timer: number | null = null;
	private dirty = false;
	private chain: Promise<void> = Promise.resolve();

	constructor(
		private readonly persist: () => Promise<void>,
		private readonly delayMs: number = DEFAULT_SAVE_DEBOUNCE_MS,
		private readonly timers: SaveTimers = WINDOW_TIMERS
	) {}

	schedule(): void {
		this.dirty = true;
		if (this.timer !== null) this.timers.clearTimeout(this.timer);
		this.timer = this.timers.setTimeout(() => {
			this.timer = null;
			void this.flush().catch((error) => {
				console.error('Marker Highlighter: failed to save settings', error);
			});
		}, this.delayMs);
	}

	flush(force = false): Promise<void> {
		if (this.timer !== null) {
			this.timers.clearTimeout(this.timer);
			this.timer = null;
		}
		if (!this.dirty && !force) return this.chain;
		this.dirty = false;
		const write = this.chain.then(() => this.persist());
		this.chain = write.catch(() => undefined);
		return write;
	}
}
