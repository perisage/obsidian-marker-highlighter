import { en, type MessageKey } from './en';
import type { UiLocale } from './resolve';
import { zh } from './zh';

export type TranslateParams = Record<string, string | number>;
export type TranslateFn = (key: MessageKey, params?: TranslateParams) => string;

export function interpolate(
	template: string,
	params?: TranslateParams
): string {
	if (!params) return template;
	return template.replace(/\{(\w+)\}/g, (match, name: string) => {
		const value = params[name];
		return value === undefined ? match : String(value);
	});
}

export function translate(
	locale: UiLocale,
	key: MessageKey,
	params?: TranslateParams
): string {
	const table = locale === 'zh' ? zh : en;
	return interpolate(table[key], params);
}
