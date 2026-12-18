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

export const DEFAULT_EXPANSION_STORE_LIMIT = 100;

/**
 * Per-note Marker Tree expansion states kept for the lifetime of the view.
 * Switching back to a note restores its previous root/heading/type
 * collapse choices; unseen notes start from the default state. States are
 * evicted least-recently-used once the store exceeds `maxEntries`.
 */
export class MarkerTreeExpansionStore {
	private states = new Map<string, MarkerTreeExpansionState>();
	private readonly headingsExpandedByDefault: boolean;
	private readonly maxEntries: number;

	constructor(
		headingsExpandedByDefault = false,
		maxEntries = DEFAULT_EXPANSION_STORE_LIMIT
	) {
		this.headingsExpandedByDefault = headingsExpandedByDefault;
		this.maxEntries = Math.max(1, Math.floor(maxEntries));
	}

	use(path: string | null | undefined): MarkerTreeExpansionState {
		if (!path) {
			return new MarkerTreeExpansionState(
				this.headingsExpandedByDefault
			);
		}
		let state = this.states.get(path);
		if (state) {
			// Refresh recency so the least-recently-used path is evicted first.
			this.states.delete(path);
			this.states.set(path, state);
			return state;
		}
		state = new MarkerTreeExpansionState(this.headingsExpandedByDefault);
		this.states.set(path, state);
		while (this.states.size > this.maxEntries) {
			const oldest = this.states.keys().next().value;
			if (oldest === undefined) break;
			this.states.delete(oldest);
		}
		return state;
	}

	has(path: string): boolean {
		return this.states.has(path);
	}

	get size(): number {
		return this.states.size;
	}
}

/**
 * Resolve the window that owns `node`'s document. Settings pages may be
 * rendered inside a popout window, so document/window listeners and timers
 * must target `node.ownerDocument` / its `defaultView` instead of the globals.
 * Falls back to the global `window` when the owner has no view (e.g. detached
 * documents or test stubs).
 */
export function resolveOwnerWindow(node: {
	ownerDocument?: Document | null;
} | null | undefined): Window {
	return node?.ownerDocument?.defaultView ?? window;
}

/**
 * Documents to listen on for dismissing a popover: the anchor's own document
 * plus host elements that live in a different document. The global
 * `document` is never added implicitly, and duplicates are removed.
 */
export function collectPopoverListenDocuments(
	anchor: { ownerDocument?: Document | null } | null | undefined,
	settingsRoot?: { ownerDocument?: Document | null } | null
): Document[] {
	const documents: Document[] = [];
	const add = (doc: Document | null | undefined) => {
		if (!doc || documents.includes(doc)) return;
		documents.push(doc);
	};
	add(anchor?.ownerDocument);
	add(settingsRoot?.ownerDocument);
	return documents;
}

/**
 * Whether `view` is still hosted by one of the currently open leaves. Used
 * to drop stale references to closed Markdown views.
 */
export function isViewInLeaves<T>(
	view: T | null | undefined,
	leaves: readonly { view: unknown }[]
): boolean {
	if (!view) return false;
	return leaves.some((leaf) => leaf.view === view);
}

/**
 * Combine an active-leaf-change payload with the remembered Markdown view:
 * a newly active Markdown view is remembered; switching to a non-Markdown
 * leaf keeps the remembered view only while it is still open.
 */
export function nextRememberedMarkdownView<T>(
	remembered: T | null,
	nextActive: T | null,
	rememberedStillOpen: boolean
): T | null {
	if (nextActive) return nextActive;
	if (remembered && rememberedStillOpen) return remembered;
	return null;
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
