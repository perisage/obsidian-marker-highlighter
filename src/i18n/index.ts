import { getLanguage, requireApiVersion } from 'obsidian';
import type { MessageKey } from './en';
import { resolveLocale, type UiLocale } from './resolve';
import { translate, type TranslateFn, type TranslateParams } from './translate';

let currentLocale: UiLocale | null = null;

function readObsidianLanguage(): string | null {
	if (requireApiVersion('1.8.7')) {
		try {
			const value = getLanguage();
			if (typeof value === 'string' && value) return value;
		} catch {
			// Ignore lookup failures and fall through to the OS locale.
		}
	}
	try {
		if (typeof navigator !== 'undefined' && navigator.language) {
			return navigator.language;
		}
	} catch {
		// Ignore navigator access failures.
	}
	return null;
}

export function refreshLocale(): UiLocale {
	currentLocale = resolveLocale(readObsidianLanguage());
	return currentLocale;
}

export function getLocale(): UiLocale {
	return currentLocale ?? refreshLocale();
}

export const t: TranslateFn = (key: MessageKey, params?: TranslateParams) =>
	translate(getLocale(), key, params);
