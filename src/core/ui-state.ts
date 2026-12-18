/**
 * Toggle membership in a set and report whether the value is now present.
 * Used for collapsible Marker Tree headings and type groups.
 */
export function toggleSetMember<T>(set: Set<T>, value: T): boolean {
	if (set.has(value)) {
		set.delete(value);
		return false;
	}
	set.add(value);
	return true;
}

/** Flip one boolean key in a collapse-state record and return its new state. */
export function toggleFlag<T extends string>(
	flags: Record<T, boolean>,
	key: T
): boolean {
	flags[key] = !flags[key];
	return flags[key];
}

/**
 * Collapse/expand state for Marker Tree groups. Headings start collapsed
 * (or expanded when `headingsExpandedByDefault` is true, used while a filter
 * is active), types start expanded and the root starts expanded; switching to
 * another note (or leaving the editor) resets all of it while refreshing the
 * same note keeps every expansion choice.
 */
export class MarkerTreeExpansionState {
	private path: string | null = null;
	private toggledHeadings = new Set<string>();
	private collapsedTypes = new Set<string>();
	private rootOpen = true;
	private readonly headingsExpandedByDefault: boolean;

	constructor(headingsExpandedByDefault = false) {
		this.headingsExpandedByDefault = headingsExpandedByDefault;
	}

	/** Returns true when the path changed and all state was reset. */
	syncPath(path: string | null): boolean {
		if (this.path === path) return false;
		this.path = path;
		this.toggledHeadings.clear();
		this.collapsedTypes.clear();
		this.rootOpen = true;
		return true;
	}

	get rootExpanded(): boolean {
		return this.rootOpen;
	}

	toggleRoot(): void {
		this.rootOpen = !this.rootOpen;
	}

	isHeadingExpanded(key: string): boolean {
		const toggled = this.toggledHeadings.has(key);
		return this.headingsExpandedByDefault ? !toggled : toggled;
	}

	toggleHeading(key: string): void {
		toggleSetMember(this.toggledHeadings, key);
	}

	isTypeExpanded(key: string): boolean {
		return !this.collapsedTypes.has(key);
	}

	toggleType(key: string): void {
		toggleSetMember(this.collapsedTypes, key);
	}
}

/**
 * Per-note Marker Tree expansion states kept for the lifetime of the view.
 * Switching back to a note restores its previous root/heading/type
 * collapse choices; unseen notes start from the default state.
 */
export class MarkerTreeExpansionStore {
	private states = new Map<string, MarkerTreeExpansionState>();
	private readonly headingsExpandedByDefault: boolean;

	constructor(headingsExpandedByDefault = false) {
		this.headingsExpandedByDefault = headingsExpandedByDefault;
	}

	use(path: string | null | undefined): MarkerTreeExpansionState {
		if (!path) {
			return new MarkerTreeExpansionState(
				this.headingsExpandedByDefault
			);
		}
		let state = this.states.get(path);
		if (!state) {
			state = new MarkerTreeExpansionState(
				this.headingsExpandedByDefault
			);
			this.states.set(path, state);
		}
		return state;
	}

	has(path: string): boolean {
		return this.states.has(path);
	}
}

interface ContainsNode {
	contains(node: Node): boolean;
}

/**
 * Whether an event target lies inside the popover or its anchor button.
 * Uses `contains` instead of `instanceof Node` so it also works when Obsidian
 * renders the settings in another window/realm.
 */
export function isInsidePopover(
	target: unknown,
	popover: ContainsNode,
	anchor: ContainsNode
): boolean {
	if (!target) return true;
	return popover.contains(target as Node) || anchor.contains(target as Node);
}

/**
 * Decide whether a popover listener event should dismiss the panel: Escape
 * always closes, other keys never do, and pointer/input events close only
 * when they happen outside the popover and its anchor.
 */
export function shouldDismissPopover(
	eventType: string,
	key: string | undefined,
	inside: boolean
): boolean {
	if (eventType === 'keydown') return key === 'Escape';
	return !inside;
}
