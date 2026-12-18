/** Idle delay before a shared vault index is released after all Marker Tree views close. */
export const VAULT_INDEX_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export interface VaultIndexTimer {
	schedule(callback: () => void, delayMs: number): unknown;
	cancel(handle: unknown): void;
}

const defaultTimer: VaultIndexTimer = {
	schedule: (callback, delayMs) => window.setTimeout(callback, delayMs),
	cancel: (handle) => window.clearTimeout(handle as number),
};

export interface VaultIndexLifecycleOptions {
	idleMs?: number;
	timer?: VaultIndexTimer;
	onExpire: () => void;
}

/**
 * Ownership rules for the plugin-level vault index:
 * - the index is only created after the first Vault-scope use;
 * - it survives while any Marker Tree view is open;
 * - after the last view closes it is released once `idleMs` passes without
 *   another view attaching;
 * - plugin unload releases it immediately.
 */
export class VaultIndexLifecycle {
	private readonly idleMs: number;
	private readonly timer: VaultIndexTimer;
	private readonly onExpire: () => void;
	private readonly openViews = new Set<object>();
	private indexed = false;
	private timerPending = false;
	private timerHandle: unknown = null;
	private disposed = false;

	constructor(options: VaultIndexLifecycleOptions) {
		this.idleMs = options.idleMs ?? VAULT_INDEX_IDLE_TIMEOUT_MS;
		this.timer = options.timer ?? defaultTimer;
		this.onExpire = options.onExpire;
	}

	get hasIndex(): boolean {
		return this.indexed;
	}

	get openViewCount(): number {
		return this.openViews.size;
	}

	get disposeScheduled(): boolean {
		return this.timerPending;
	}

	markIndexCreated(): void {
		if (this.disposed) return;
		this.indexed = true;
		this.cancelTimer();
	}

	markIndexDisposed(): void {
		this.indexed = false;
		this.cancelTimer();
	}

	attachView(view: object): void {
		if (this.disposed || this.openViews.has(view)) return;
		this.openViews.add(view);
		this.cancelTimer();
	}

	detachView(view: object): void {
		if (!this.openViews.delete(view)) return;
		if (this.disposed || this.openViews.size > 0 || !this.indexed) return;
		this.scheduleDispose();
	}

	/** Release the index immediately, e.g. when the plugin unloads. */
	shutdown(): void {
		if (this.disposed) return;
		this.disposed = true;
		this.cancelTimer();
		this.openViews.clear();
		if (this.indexed) {
			this.indexed = false;
			this.onExpire();
		}
	}

	private scheduleDispose(): void {
		if (this.timerPending) return;
		this.timerPending = true;
		this.timerHandle = this.timer.schedule(() => {
			this.timerPending = false;
			this.timerHandle = null;
			if (this.disposed || !this.indexed) return;
			this.indexed = false;
			this.onExpire();
		}, this.idleMs);
	}

	private cancelTimer(): void {
		if (!this.timerPending) return;
		this.timerPending = false;
		this.timer.cancel(this.timerHandle);
		this.timerHandle = null;
	}
}
