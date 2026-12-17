import { applyCustomMarkerOrder } from '../../core/order';
import type { MarkerItem } from '../../core/types';

export interface CustomDragDeps {
	/** Root element containing every rendered marker card. */
	root: () => HTMLElement;
	items: () => MarkerItem[];
	scheduleRefresh: () => void;
	rerender: () => void;
	setCancel: (cancel: (() => void) | null) => void;
}

function wrapperFor(card: HTMLElement): HTMLElement {
	const parent = card.parentElement;
	if (parent && parent.classList.contains('cc-marker-definition')) return parent;
	return card;
}

function cardIn(wrapper: HTMLElement): HTMLElement | null {
	if (wrapper.classList.contains('cc-setting-card')) return wrapper;
	return wrapper.querySelector<HTMLElement>('.cc-setting-card');
}

export function attachCustomMarkerDrag(
	card: HTMLElement,
	handle: HTMLElement,
	deps: CustomDragDeps
): void {
	const beginDrag = (startY: number, pointerId: number | null): void => {
		const draggedWrapper = wrapperFor(card);
		const container = draggedWrapper.parentElement;
		if (!container) return;
		deps.setCancel(null);

		const allCards = Array.from(
			deps.root().querySelectorAll<HTMLElement>('.cc-setting-card[data-custom="true"]')
		).filter((candidate) => !candidate.hasAttribute('data-draft'));
		const initialWrappers = allCards
			.map((candidate) => wrapperFor(candidate))
			.filter((wrapper) => wrapper.parentElement === container);
		const initialIndex = initialWrappers.indexOf(draggedWrapper);
		if (initialIndex < 0) return;
		const others = initialWrappers.filter((wrapper) => wrapper !== draggedWrapper);
		const initialRect = draggedWrapper.getBoundingClientRect();
		const cardRect = card.getBoundingClientRect();
		const grabOffsetY = startY - initialRect.top;
		const usePointerCapture = pointerId !== null;
		const originalCardStyle = card.getAttribute('style');
		const originalWrapperStyle = draggedWrapper.getAttribute('style');
		let dragging = false;
		let finished = false;
		let placeholder: HTMLElement | null = null;
		let dropIndex = initialIndex;
		let currentIndex = initialIndex;

		const setImportant = (
			el: HTMLElement,
			name: string,
			value: string
		): void => {
			el.style.setProperty(name, value, 'important');
		};

		const cancelAnimations = (el: HTMLElement): void => {
			if (typeof el.getAnimations !== 'function') return;
			for (const animation of el.getAnimations()) animation.cancel();
		};

		// Compare the floating card's center against the remaining wrappers'
		// layout boxes (offsetTop ignores running FLIP transforms, so
		// mid-animation shifts cannot feed back into the target slot).
		const computeDropIndex = (pointerY: number): number => {
			const containerTop = container.getBoundingClientRect().top;
			const cardCenter =
				pointerY -
				grabOffsetY +
				initialRect.height / 2 -
				containerTop;
			let index = 0;
			for (const el of others) {
				const center = el.offsetTop + el.offsetHeight / 2;
				if (center < cardCenter) index++;
			}
			return index;
		};

		// Move the dashed slot to the new insertion point and FLIP-slide
		// every affected wrapper (and the slot itself) from its old visual
		// position to its new layout position.
		const movePlaceholder = (index: number): void => {
			if (!placeholder || index === currentIndex) return;
			const target = placeholder;
			const animated: HTMLElement[] = [...others, target];
			const oldTops = new Map<HTMLElement, number>();
			for (const el of animated) {
				oldTops.set(el, el.getBoundingClientRect().top);
			}
			for (const el of animated) cancelAnimations(el);
			container.insertBefore(target, others[index] ?? null);
			currentIndex = index;
			for (const el of animated) {
				const oldTop = oldTops.get(el);
				if (oldTop === undefined) continue;
				const delta = oldTop - el.getBoundingClientRect().top;
				if (Math.abs(delta) < 0.5 || typeof el.animate !== 'function') {
					continue;
				}
				el.animate(
					[
						{ transform: `translateY(${delta}px)` },
						{ transform: 'translateY(0)' },
					],
					{
						duration: 170,
						easing: 'cubic-bezier(0.2, 0, 0, 1)',
					}
				);
			}
		};

		const startDragging = (): void => {
			const containerRect = container.getBoundingClientRect();
			container.addClass('is-reordering', 'cc-marker-drop-container');
			document.body.classList.add('cc-marker-dragging');

			placeholder = createDiv({ cls: 'cc-card-drag-placeholder' });
			placeholder.style.height = `${initialRect.height}px`;
			container.insertBefore(placeholder, draggedWrapper);

			// Collapse the wrapper so the floating card can be positioned
			// relative to the shared container without leaving a gap. The card
			// stays rendered because the wrapper keeps `overflow: visible`.
			if (draggedWrapper !== card) {
				setImportant(draggedWrapper, 'height', '0px');
				setImportant(draggedWrapper, 'min-height', '0px');
				setImportant(draggedWrapper, 'padding-top', '0px');
				setImportant(draggedWrapper, 'padding-bottom', '0px');
				setImportant(draggedWrapper, 'margin-top', '0px');
				setImportant(draggedWrapper, 'margin-bottom', '0px');
				setImportant(draggedWrapper, 'border-top-width', '0px');
				setImportant(draggedWrapper, 'border-bottom-width', '0px');
				setImportant(draggedWrapper, 'overflow', 'visible');
			}

			// Float the real card element itself (no clone, no body-level
			// overlay) so it always renders in the same DOM it came from and
			// tracks the pointer on every mousemove.
			card.addClass('is-floating');
			setImportant(card, 'position', 'absolute');
			setImportant(card, 'left', `${cardRect.left - containerRect.left}px`);
			setImportant(card, 'top', `${cardRect.top - containerRect.top}px`);
			setImportant(card, 'width', `${cardRect.width}px`);
			setImportant(card, 'height', `${cardRect.height}px`);
			setImportant(card, 'margin', '0');
			setImportant(card, 'z-index', '1000');
			setImportant(card, 'pointer-events', 'none');
			setImportant(card, 'transition', 'none');
			setImportant(card, 'will-change', 'transform');
		};

		const handleMove = (clientY: number): void => {
			if (!dragging) {
				if (Math.abs(clientY - startY) < 3) return;
				dragging = true;
				startDragging();
				if (pointerId !== null) {
					try {
						handle.setPointerCapture(pointerId);
					} catch {
						// Best-effort; window listeners still receive moves.
					}
				}
			}
			setImportant(
				card,
				'transform',
				`translate3d(0, ${clientY - startY}px, 0)`
			);
			const nextIndex = computeDropIndex(clientY);
			if (nextIndex !== dropIndex) {
				dropIndex = nextIndex;
				movePlaceholder(dropIndex);
			}
		};

		const finish = (commit: boolean): void => {
			if (finished) return;
			finished = true;
			if (usePointerCapture) {
				window.removeEventListener('pointermove', onPointerMove, true);
				window.removeEventListener('pointerup', onPointerUp, true);
				window.removeEventListener('pointercancel', onPointerCancel, true);
			} else {
				window.removeEventListener('mousemove', onMouseMove, true);
				window.removeEventListener('mouseup', onMouseUp, true);
			}
			window.removeEventListener('keydown', onKeyDown, true);
			window.removeEventListener('blur', onBlur);
			deps.setCancel(null);
			if (pointerId !== null) {
				try {
					handle.releasePointerCapture(pointerId);
				} catch {
					// Capture may never have been acquired.
				}
			}
			for (const el of others) cancelAnimations(el);
			if (placeholder) cancelAnimations(placeholder);
			placeholder?.remove();
			placeholder = null;
			container.removeClass('is-reordering', 'cc-marker-drop-container');
			document.body.classList.remove('cc-marker-dragging');
			card.removeClass('is-floating');
			if (originalCardStyle === null) {
				card.removeAttribute('style');
			} else {
				card.setAttribute('style', originalCardStyle);
			}
			if (originalWrapperStyle === null) {
				draggedWrapper.removeAttribute('style');
			} else {
				draggedWrapper.setAttribute('style', originalWrapperStyle);
			}
			if (!dragging || !commit) return;
			if (dropIndex === initialIndex || initialIndex < 0) return;

			const items = deps.items();
			const ordered = others
				.map((wrapper) => cardIn(wrapper))
				.map((other) => (other ? items[Number(other.dataset.index)] : undefined))
				.filter(
					(entry): entry is MarkerItem =>
						entry !== undefined && entry.preset !== true
				);
			const draggedItem = items[Number(card.dataset.index)];
			if (!draggedItem || draggedItem.preset === true) return;
			ordered.splice(dropIndex, 0, draggedItem);
			if (applyCustomMarkerOrder(items, ordered)) {
				deps.scheduleRefresh();
			}
			deps.rerender();
		};

		const onMouseMove = (moveEvent: MouseEvent) => {
			moveEvent.preventDefault();
			handleMove(moveEvent.clientY);
		};
		const onMouseUp = (upEvent: MouseEvent) => {
			if (upEvent.button !== 0) return;
			finish(true);
		};
		const onPointerMove = (moveEvent: PointerEvent) => {
			if (moveEvent.pointerId !== pointerId) return;
			moveEvent.preventDefault();
			handleMove(moveEvent.clientY);
		};
		const onPointerUp = (upEvent: PointerEvent) => {
			if (upEvent.pointerId !== pointerId) return;
			finish(true);
		};
		const onPointerCancel = (cancelEvent: PointerEvent) => {
			if (cancelEvent.pointerId !== pointerId) return;
			finish(false);
		};
		const onKeyDown = (keyEvent: KeyboardEvent) => {
			if (keyEvent.key !== 'Escape') return;
			keyEvent.preventDefault();
			finish(false);
		};
		const onBlur = () => finish(false);

		deps.setCancel(() => finish(false));
		if (usePointerCapture) {
			window.addEventListener('pointermove', onPointerMove, true);
			window.addEventListener('pointerup', onPointerUp, true);
			window.addEventListener('pointercancel', onPointerCancel, true);
		} else {
			window.addEventListener('mousemove', onMouseMove, true);
			window.addEventListener('mouseup', onMouseUp, true);
		}
		window.addEventListener('keydown', onKeyDown, true);
		window.addEventListener('blur', onBlur);
	};

	// Never let the browser start its own native drag from the handle.
	handle.addEventListener('dragstart', (event) => event.preventDefault());
	// Mouse uses the classic mouse event path (rock-solid in Electron);
	// touch and pen use pointer events.
	handle.addEventListener('mousedown', (event) => {
		if (event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		beginDrag(event.clientY, null);
	});
	handle.addEventListener('pointerdown', (event) => {
		if (event.pointerType === 'mouse') return;
		event.preventDefault();
		event.stopPropagation();
		beginDrag(event.clientY, event.pointerId);
	});
}
