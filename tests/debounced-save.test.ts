import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	DebouncedSaver,
	DEFAULT_SAVE_DEBOUNCE_MS,
	type SaveTimers,
} from '../src/core/debounced-save';

class FakeTimers implements SaveTimers {
	private now = 0;
	private nextHandle = 1;
	private readonly tasks = new Map<
		number,
		{ at: number; callback: () => void }
	>();

	setTimeout(callback: () => void, delayMs: number): number {
		const handle = this.nextHandle++;
		this.tasks.set(handle, { at: this.now + delayMs, callback });
		return handle;
	}

	clearTimeout(handle: number): void {
		this.tasks.delete(handle);
	}

	get pending(): number {
		return this.tasks.size;
	}

	async advance(ms: number): Promise<void> {
		const target = this.now + ms;
		for (;;) {
			let nextHandle: number | null = null;
			let nextAt = Number.POSITIVE_INFINITY;
			for (const [handle, task] of this.tasks) {
				if (task.at <= target && task.at < nextAt) {
					nextAt = task.at;
					nextHandle = handle;
				}
			}
			if (nextHandle === null) break;
			const task = this.tasks.get(nextHandle);
			this.tasks.delete(nextHandle);
			if (!task) break;
			this.now = task.at;
			task.callback();
			for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
		}
		this.now = target;
	}
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe('DebouncedSaver', () => {
	it('coalesces repeated schedules into one deferred write', async () => {
		const timers = new FakeTimers();
		const persist = vi.fn(async () => {});
		const saver = new DebouncedSaver(persist, DEFAULT_SAVE_DEBOUNCE_MS, timers);

		saver.schedule();
		await timers.advance(DEFAULT_SAVE_DEBOUNCE_MS - 100);
		expect(timers.pending).toBe(1);
		saver.schedule();
		await timers.advance(DEFAULT_SAVE_DEBOUNCE_MS - 1);
		expect(persist).not.toHaveBeenCalled();

		await timers.advance(1);
		expect(persist).toHaveBeenCalledTimes(1);
		expect(timers.pending).toBe(0);
	});

	it('flushes immediately and cancels the pending timer', async () => {
		const timers = new FakeTimers();
		const persist = vi.fn(async () => {});
		const saver = new DebouncedSaver(persist, DEFAULT_SAVE_DEBOUNCE_MS, timers);

		saver.schedule();
		await saver.flush();
		expect(persist).toHaveBeenCalledTimes(1);
		expect(timers.pending).toBe(0);

		await timers.advance(DEFAULT_SAVE_DEBOUNCE_MS * 3);
		expect(persist).toHaveBeenCalledTimes(1);
	});

	it('does not write when flushing without pending changes', async () => {
		const timers = new FakeTimers();
		const persist = vi.fn(async () => {});
		const saver = new DebouncedSaver(persist, DEFAULT_SAVE_DEBOUNCE_MS, timers);

		await saver.flush();
		expect(persist).not.toHaveBeenCalled();

		await saver.flush(true);
		expect(persist).toHaveBeenCalledTimes(1);

		await saver.flush();
		expect(persist).toHaveBeenCalledTimes(1);
	});

	it('does not rewrite after the timer already persisted', async () => {
		const timers = new FakeTimers();
		const persist = vi.fn(async () => {});
		const saver = new DebouncedSaver(persist, DEFAULT_SAVE_DEBOUNCE_MS, timers);

		saver.schedule();
		await timers.advance(DEFAULT_SAVE_DEBOUNCE_MS);
		expect(persist).toHaveBeenCalledTimes(1);

		await saver.flush();
		expect(persist).toHaveBeenCalledTimes(1);
	});

	it('serializes concurrent flushes in call order', async () => {
		const timers = new FakeTimers();
		const calls: number[] = [];
		let releaseFirst = () => {};
		const gate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});
		const persist = vi.fn(async () => {
			const index = calls.length;
			calls.push(index);
			if (index === 0) await gate;
		});
		const saver = new DebouncedSaver(persist, DEFAULT_SAVE_DEBOUNCE_MS, timers);

		saver.schedule();
		const first = saver.flush();
		saver.schedule();
		const second = saver.flush();

		await Promise.resolve();
		expect(calls).toEqual([0]);

		releaseFirst();
		await Promise.all([first, second]);
		expect(calls).toEqual([0, 1]);
	});

	it('keeps writing after a failed save', async () => {
		const timers = new FakeTimers();
		const persist = vi
			.fn<() => Promise<void>>()
			.mockRejectedValueOnce(new Error('disk full'))
			.mockResolvedValue(undefined);
		const saver = new DebouncedSaver(persist, DEFAULT_SAVE_DEBOUNCE_MS, timers);

		saver.schedule();
		await expect(saver.flush()).rejects.toThrow('disk full');

		saver.schedule();
		await expect(saver.flush()).resolves.toBeUndefined();
		expect(persist).toHaveBeenCalledTimes(2);
	});

	it('logs timer-path failures and accepts later writes', async () => {
		const timers = new FakeTimers();
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const persist = vi
			.fn<() => Promise<void>>()
			.mockRejectedValueOnce(new Error('disk full'))
			.mockResolvedValue(undefined);
		const saver = new DebouncedSaver(persist, DEFAULT_SAVE_DEBOUNCE_MS, timers);

		saver.schedule();
		await timers.advance(DEFAULT_SAVE_DEBOUNCE_MS);
		expect(errorSpy).toHaveBeenCalledTimes(1);
		expect(persist).toHaveBeenCalledTimes(1);

		saver.schedule();
		await timers.advance(DEFAULT_SAVE_DEBOUNCE_MS);
		expect(persist).toHaveBeenCalledTimes(2);
	});

	it('writes again when scheduled while a flush is in flight', async () => {
		const timers = new FakeTimers();
		let releaseFirst = () => {};
		const gate = new Promise<void>((resolve) => {
			releaseFirst = resolve;
		});
		let calls = 0;
		const persist = vi.fn(async () => {
			calls += 1;
			if (calls === 1) await gate;
		});
		const saver = new DebouncedSaver(persist, DEFAULT_SAVE_DEBOUNCE_MS, timers);

		const first = saver.flush(true);
		saver.schedule();
		const second = saver.flush();

		await Promise.resolve();
		expect(calls).toBe(1);

		releaseFirst();
		await Promise.all([first, second]);
		expect(calls).toBe(2);
	});
});
