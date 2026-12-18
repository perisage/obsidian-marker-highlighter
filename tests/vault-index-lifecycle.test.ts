import { describe, expect, it } from 'vitest';
import {
	VAULT_INDEX_IDLE_TIMEOUT_MS,
	VaultIndexLifecycle,
} from '../src/core/vault-index-lifecycle';

interface ScheduledTimer {
	id: number;
	delayMs: number;
	callback: () => void;
	cancelled: boolean;
	fired: boolean;
}

class ManualTimer {
	readonly scheduled: ScheduledTimer[] = [];
	private nextId = 1;

	schedule(callback: () => void, delayMs: number): unknown {
		const id = this.nextId++;
		this.scheduled.push({ id, delayMs, callback, cancelled: false, fired: false });
		return id;
	}

	cancel(handle: unknown): void {
		const entry = this.scheduled.find((item) => item.id === handle);
		if (entry) entry.cancelled = true;
	}

	get activeCount(): number {
		return this.scheduled.filter((item) => !item.cancelled && !item.fired)
			.length;
	}

	fire(handle: unknown): void {
		const entry = this.scheduled.find((item) => item.id === handle);
		if (!entry || entry.cancelled || entry.fired) return;
		entry.fired = true;
		entry.callback();
	}
}

describe('vault index lifecycle', () => {
	it('does not schedule disposal before an index exists', () => {
		const timer = new ManualTimer();
		let expired = 0;
		const lifecycle = new VaultIndexLifecycle({
			timer,
			onExpire: () => expired++,
		});
		const view = {};

		lifecycle.attachView(view);
		lifecycle.detachView(view);

		expect(timer.scheduled).toHaveLength(0);
		expect(lifecycle.hasIndex).toBe(false);
		expect(expired).toBe(0);
	});

	it('uses a 30 minute idle delay by default', () => {
		const timer = new ManualTimer();
		const lifecycle = new VaultIndexLifecycle({
			timer,
			onExpire: () => {},
		});
		const view = {};

		expect(VAULT_INDEX_IDLE_TIMEOUT_MS).toBe(30 * 60 * 1000);
		lifecycle.attachView(view);
		lifecycle.markIndexCreated();
		lifecycle.detachView(view);

		expect(timer.scheduled).toHaveLength(1);
		expect(timer.scheduled[0]?.delayMs).toBe(30 * 60 * 1000);
		expect(lifecycle.disposeScheduled).toBe(true);
	});

	it('keeps the index while another Marker Tree view stays open', () => {
		const timer = new ManualTimer();
		let expired = 0;
		const lifecycle = new VaultIndexLifecycle({
			timer,
			onExpire: () => expired++,
		});
		const first = {};
		const second = {};
		lifecycle.attachView(first);
		lifecycle.attachView(second);
		lifecycle.markIndexCreated();

		lifecycle.detachView(first);
		expect(timer.scheduled).toHaveLength(0);
		expect(lifecycle.disposeScheduled).toBe(false);
		expect(lifecycle.hasIndex).toBe(true);

		lifecycle.detachView(second);
		expect(timer.scheduled).toHaveLength(1);
		const scheduled = timer.scheduled[0];
		expect(scheduled).toBeDefined();
		timer.fire(scheduled!.id);

		expect(expired).toBe(1);
		expect(lifecycle.hasIndex).toBe(false);
		expect(lifecycle.disposeScheduled).toBe(false);
	});

	it('cancels the pending disposal when a view reopens', () => {
		const timer = new ManualTimer();
		let expired = 0;
		const lifecycle = new VaultIndexLifecycle({
			timer,
			idleMs: 1000,
			onExpire: () => expired++,
		});
		const view = {};
		lifecycle.attachView(view);
		lifecycle.markIndexCreated();
		lifecycle.detachView(view);
		const firstTimer = timer.scheduled[0];
		expect(firstTimer).toBeDefined();
		expect(timer.activeCount).toBe(1);

		lifecycle.attachView(view);
		expect(lifecycle.disposeScheduled).toBe(false);
		expect(timer.activeCount).toBe(0);
		timer.fire(firstTimer!.id);
		expect(expired).toBe(0);
		expect(lifecycle.hasIndex).toBe(true);

		lifecycle.detachView(view);
		expect(timer.scheduled).toHaveLength(2);
		const secondTimer = timer.scheduled[1];
		expect(timer.activeCount).toBe(1);
		timer.fire(secondTimer!.id);
		expect(expired).toBe(1);
		expect(lifecycle.hasIndex).toBe(false);
	});

	it('releases immediately on shutdown and ignores later use', () => {
		const timer = new ManualTimer();
		let expired = 0;
		const lifecycle = new VaultIndexLifecycle({
			timer,
			onExpire: () => expired++,
		});
		const view = {};
		lifecycle.attachView(view);
		lifecycle.markIndexCreated();
		lifecycle.detachView(view);
		expect(timer.activeCount).toBe(1);

		lifecycle.shutdown();
		expect(expired).toBe(1);
		expect(lifecycle.hasIndex).toBe(false);
		expect(lifecycle.disposeScheduled).toBe(false);
		expect(timer.activeCount).toBe(0);
		expect(lifecycle.openViewCount).toBe(0);

		lifecycle.attachView(view);
		lifecycle.markIndexCreated();
		lifecycle.detachView(view);
		lifecycle.shutdown();
		timer.fire(timer.scheduled[0]!.id);

		expect(lifecycle.hasIndex).toBe(false);
		expect(lifecycle.openViewCount).toBe(0);
		expect(timer.scheduled).toHaveLength(1);
		expect(expired).toBe(1);
	});

	it('can create a fresh index after an idle release', () => {
		const timer = new ManualTimer();
		let expired = 0;
		const lifecycle = new VaultIndexLifecycle({
			timer,
			idleMs: 1000,
			onExpire: () => expired++,
		});
		const view = {};
		lifecycle.attachView(view);
		lifecycle.markIndexCreated();
		lifecycle.detachView(view);
		timer.fire(timer.scheduled[0]!.id);
		expect(expired).toBe(1);
		expect(lifecycle.hasIndex).toBe(false);

		lifecycle.attachView(view);
		lifecycle.markIndexCreated();
		expect(lifecycle.hasIndex).toBe(true);
		lifecycle.detachView(view);
		expect(timer.scheduled).toHaveLength(2);
		timer.fire(timer.scheduled[1]!.id);
		expect(expired).toBe(2);
	});

	it('counts each view only once', () => {
		const timer = new ManualTimer();
		let expired = 0;
		const lifecycle = new VaultIndexLifecycle({
			timer,
			onExpire: () => expired++,
		});
		const view = {};
		lifecycle.attachView(view);
		lifecycle.attachView(view);
		expect(lifecycle.openViewCount).toBe(1);
		lifecycle.markIndexCreated();

		lifecycle.detachView(view);
		lifecycle.detachView(view);
		expect(lifecycle.openViewCount).toBe(0);
		expect(timer.scheduled).toHaveLength(1);
		timer.fire(timer.scheduled[0]!.id);
		expect(expired).toBe(1);
	});
});
