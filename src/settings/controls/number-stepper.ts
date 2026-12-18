import { setIcon } from 'obsidian';
import { t } from '../../i18n';

export interface NumberStepperOptions {
	min: number;
	max: number;
	step?: number;
	label: string;
	onChange: (value: number) => void;
}

export interface NumberStepperController {
	sync(): void;
	setDisabled(value: boolean): void;
	dispose(): void;
}

// Compact vertical up/down stepper placed inside a .cc-number-group.
// Click / tap steps by one; holding repeats quickly after a short delay.
// Typing directly into the input stays fully supported.
export function buildNumberStepper(
	groupEl: HTMLElement,
	inputEl: HTMLInputElement,
	{ min, max, step = 1, label, onChange }: NumberStepperOptions
): NumberStepperController {
	const stepper = groupEl.createDiv({ cls: 'cc-number-stepper' });

	let disabled = false;
	let disposed = false;
	let holdDelay: number | null = null;
	let holdInterval: number | null = null;
	let activePointerId: number | null = null;
	let activeBtn: HTMLButtonElement | null = null;
	// The document/window that owns the element currently holding the pointer.
	// Listeners and timers are registered and removed through these references
	// so settings rendered in a popout window work in that window only.
	let activeDoc: Document | null = null;
	let activeWin: Window | null = null;

	const stopRepeat = () => {
		if (holdDelay !== null) {
			(activeWin ?? window).clearTimeout(holdDelay);
			holdDelay = null;
		}
		if (holdInterval !== null) {
			(activeWin ?? window).clearInterval(holdInterval);
			holdInterval = null;
		}
		activePointerId = null;
		activeBtn = null;
		const win = activeWin;
		const doc = activeDoc;
		activeWin = null;
		activeDoc = null;
		if (win) {
			win.removeEventListener('pointerup', stopRepeat, true);
			win.removeEventListener('pointercancel', stopRepeat, true);
			win.removeEventListener('pointermove', onPointerMove, true);
			win.removeEventListener('mouseup', stopRepeat, true);
			win.removeEventListener('blur', stopRepeat);
		}
		if (doc) {
			doc.removeEventListener('pointerup', stopRepeat, true);
			doc.removeEventListener('pointercancel', stopRepeat, true);
			doc.removeEventListener('mouseup', stopRepeat, true);
		}
	};

	const onPointerMove = (event: PointerEvent) => {
		if (activePointerId === null || !activeBtn) return;
		if (event.pointerId !== activePointerId) return;
		const rect = activeBtn.getBoundingClientRect();
		const pad = 4;
		if (
			event.clientX < rect.left - pad ||
			event.clientX > rect.right + pad ||
			event.clientY < rect.top - pad ||
			event.clientY > rect.bottom + pad
		) {
			stopRepeat();
		}
	};

	const upBtn = stepper.createEl('button', {
		cls: 'cc-step-btn cc-step-up',
		attr: {
			type: 'button',
			'aria-label': t('stepper.increase', { label }),
			title: t('stepper.increaseTitle', { label, step }),
		},
	});
	setIcon(upBtn, 'chevron-up');

	const downBtn = stepper.createEl('button', {
		cls: 'cc-step-btn cc-step-down',
		attr: {
			type: 'button',
			'aria-label': t('stepper.decrease', { label }),
			title: t('stepper.decreaseTitle', { label, step }),
		},
	});
	setIcon(downBtn, 'chevron-down');

	const getValue = (): number => {
		const raw = Number(inputEl.value);
		return Number.isFinite(raw) ? raw : min;
	};

	const sync = () => {
		if (disposed || disabled) stopRepeat();
		const value = getValue();
		upBtn.disabled = disposed || disabled || value >= max;
		downBtn.disabled = disposed || disabled || value <= min;
	};

	const stepOnce = (delta: number) => {
		if (disposed || disabled) return;
		const base = getValue();
		const next = Math.max(min, Math.min(max, base + delta * step));
		if (next === base) {
			sync();
			return;
		}
		inputEl.value = String(next);
		onChange(next);
		sync();
	};

	const bindStepper = (btn: HTMLButtonElement, delta: number) => {
		const startHold = () => {
			// Immediate single step; only schedule auto-repeat for a real
			// hold after the delay. Releasing before then leaves exactly
			// one step and clears the pending timer.
			stepOnce(delta);
			if ((delta > 0 && upBtn.disabled) || (delta < 0 && downBtn.disabled)) return;
			const win = activeWin ?? window;
			holdDelay = win.setTimeout(() => {
				holdDelay = null;
				if (!activeWin) return;
				holdInterval = activeWin.setInterval(() => {
					if (disposed || disabled) {
						stopRepeat();
						return;
					}
					stepOnce(delta);
					if ((delta > 0 && upBtn.disabled) || (delta < 0 && downBtn.disabled)) {
						stopRepeat();
					}
				}, 55);
			}, 350);
		};

		btn.addEventListener('pointerdown', (event) => {
			if (disposed || event.button !== 0 || disabled) return;
			event.preventDefault();
			// Clear any previous hold first, then register release handlers
			// so pointerup always cancels the delayed/continuous repeat.
			stopRepeat();
			const doc = btn.ownerDocument;
			const win = doc.defaultView ?? window;
			activeDoc = doc;
			activeWin = win;
			activePointerId = event.pointerId;
			activeBtn = btn;
			win.addEventListener('pointerup', stopRepeat, true);
			win.addEventListener('pointercancel', stopRepeat, true);
			win.addEventListener('pointermove', onPointerMove, true);
			win.addEventListener('mouseup', stopRepeat, true);
			win.addEventListener('blur', stopRepeat);
			doc.addEventListener('pointerup', stopRepeat, true);
			doc.addEventListener('pointercancel', stopRepeat, true);
			doc.addEventListener('mouseup', stopRepeat, true);
			startHold();
		});

		// Direct button listeners back up the window/document listeners: a
		// release, cancel, lost capture, touch end or the pointer leaving
		// the button always stops a pending/pending-repeat hold.
		btn.addEventListener('pointerup', stopRepeat);
		btn.addEventListener('pointercancel', stopRepeat);
		btn.addEventListener('mouseup', stopRepeat);
		btn.addEventListener('mouseleave', stopRepeat);
		btn.addEventListener('lostpointercapture', stopRepeat);
		btn.addEventListener('touchend', stopRepeat);
		btn.addEventListener('touchcancel', stopRepeat);

		// Keyboard activation (Enter/Space) and assistive clicks have
		// detail === 0; pointer clicks are already handled on pointerdown.
		btn.addEventListener('click', (event) => {
			// Any click means the physical press has ended; make sure a
			// pending/active repeat can never survive a release.
			stopRepeat();
			if (disposed || event.detail !== 0) return;
			stepOnce(delta);
		});

		btn.addEventListener('contextmenu', (event) => event.preventDefault());
	};

	bindStepper(upBtn, 1);
	bindStepper(downBtn, -1);
	sync();

	return {
		sync,
		setDisabled(value: boolean) {
			disabled = value === true;
			sync();
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			stopRepeat();
			upBtn.disabled = true;
			downBtn.disabled = true;
			stepper.remove();
		},
	};
}
