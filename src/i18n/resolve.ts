export type UiLocale = 'en' | 'zh';

/** Maps an Obsidian language code (e.g. `zh`, `zh-TW`, `en`) to a UI locale. */
export function resolveLocale(raw: string | null | undefined): UiLocale {
	const value = (raw ?? '').trim().toLowerCase();
	if (value === 'zh' || value.startsWith('zh-') || value.startsWith('zh_')) {
		return 'zh';
	}
	return 'en';
}
