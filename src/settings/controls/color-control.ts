import { COLOR_PALETTE } from '../../core/constants';
import { isValidHex } from '../../core/style';
import {
	collectPopoverListenDocuments,
	isInsidePopover,
	shouldDismissPopover,
} from '../../core/ui-state';
import { t } from '../../i18n';

interface ColorPopoverHandle {
	el: HTMLElement;
	cleanup: () => void;
}

export class ColorPopoverManager {
	private popover: ColorPopoverHandle | null = null;

	open(
		anchor: HTMLElement,
		current: string,
		onPick: (color: string) => void,
		settingsRoot: HTMLElement | null
	): void {
		this.close();

		// Render the palette inside the field itself (position: absolute) so it
		// follows the settings scroll and never depends on body-level stacking.
		const host = anchor.closest<HTMLElement>('.cc-field') || anchor.parentElement || anchor;
		const pop = host.createDiv({ cls: 'cc-color-popover' });
		pop.createDiv({ cls: 'cc-popover-title', text: t('color.presetColors') });

		const grid = pop.createDiv({ cls: 'cc-swatch-grid' });
		for (const color of COLOR_PALETTE) {
			const swatch = grid.createEl('button', {
				cls: 'cc-palette-swatch',
				attr: { type: 'button', title: color },
			});
			swatch.style.backgroundColor = color;
			if (String(color).toLowerCase() === String(current).toLowerCase()) {
				swatch.addClass('is-active');
			}
			swatch.addEventListener('click', () => {
				onPick(color);
				this.close();
			});
		}

		const customRow = pop.createDiv({ cls: 'cc-popover-custom' });
		const customBtn = customRow.createEl('button', {
			cls: 'cc-custom-color-btn',
			attr: { type: 'button' },
		});
		customBtn.createSpan({ cls: 'cc-custom-color-dot' });
		customBtn.createSpan({ text: t('color.customColor') });

		const nativeInput = customRow.createEl('input', {
			cls: 'cc-native-color',
			attr: { type: 'color', 'aria-label': t('color.customColorAria') },
		});
		nativeInput.value = isValidHex(current) ? current : '#b1ffff';
		customBtn.addEventListener('click', () => nativeInput.click());
		nativeInput.addEventListener('input', () => onPick(nativeInput.value));
		nativeInput.addEventListener('change', () => {
			onPick(nativeInput.value);
			this.close();
		});

		const onOutsideInteraction = (event: Event) => {
			// Use `contains` instead of `instanceof Node`: Obsidian can render
			// settings in another window/realm where the global Node constructor
			// belongs to a different realm and the check would fail.
			const inside = isInsidePopover(event.target, pop, anchor);
			if (!shouldDismissPopover(event.type, undefined, inside)) return;
			// Dismiss without picking a color: the previously selected color
			// stays untouched and the panel closes as soon as the user starts
			// editing any other setting (pointer, mouse, touch or keyboard).
			this.close();
		};
		const onKeyDown = (event: Event) => {
			if (
				shouldDismissPopover(
					'keydown',
					(event as KeyboardEvent).key,
					true
				)
			) {
				this.close();
			}
		};

		// Registered synchronously: the pointerdown/mousedown that opened the
		// popover has already finished dispatching, so it cannot re-close the
		// panel, and there is no timer gap during which interactions could
		// slip through unobserved. Listen on the anchor's own document (which
		// may belong to a popout window) rather than the global `document`.
		const listenTargets: EventTarget[] = collectPopoverListenDocuments(
			anchor,
			settingsRoot
		);
		if (listenTargets.length === 0) listenTargets.push(anchor.ownerDocument);
		const outsideEvents = [
			'pointerdown',
			'mousedown',
			'touchstart',
			'focusin',
			'click',
			'input',
			'change',
		] as const;
		for (const target of listenTargets) {
			for (const type of outsideEvents) {
				target.addEventListener(type, onOutsideInteraction, true);
			}
			target.addEventListener('keydown', onKeyDown, true);
		}

		this.popover = {
			el: pop,
			cleanup: () => {
				for (const target of listenTargets) {
					for (const type of outsideEvents) {
						target.removeEventListener(type, onOutsideInteraction, true);
					}
					target.removeEventListener('keydown', onKeyDown, true);
				}
				pop.remove();
			},
		};
	}

	close(): void {
		if (!this.popover) return;
		this.popover.cleanup();
		this.popover = null;
	}
}

export interface ColorControlParts {
	swatch: HTMLButtonElement;
	sync: () => void;
}

export function buildColorControl(
	control: HTMLElement,
	getColor: () => string,
	setColor: (color: string) => void,
	popover: ColorPopoverManager,
	settingsRoot: HTMLElement | null
): ColorControlParts {
	const swatch = control.createEl('button', {
		cls: 'cc-color-swatch',
		attr: {
			type: 'button',
			'aria-label': t('color.pickColor'),
			title: t('color.pickColor'),
		},
	});
	const hex = control.createSpan({ cls: 'cc-color-hex' });

	const sync = () => {
		const color = getColor();
		swatch.style.backgroundColor = color;
		hex.setText(String(color).toUpperCase());
	};
	sync();

	swatch.addEventListener('click', (event) => {
		event.stopPropagation();
		if (swatch.disabled) return;
		popover.open(
			swatch,
			getColor(),
			(color) => {
				setColor(color);
				sync();
			},
			settingsRoot
		);
	});

	return { swatch, sync };
}
