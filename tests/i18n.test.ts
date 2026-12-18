import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import type { MessageKey } from '../src/i18n/en';
import { resolveLocale } from '../src/i18n/resolve';
import { interpolate, translate } from '../src/i18n/translate';
import { zh } from '../src/i18n/zh';
import {
	buildMarkerAliases,
	buildMarkerDescription,
	buildSectionAliases,
} from '../src/settings/search';

function placeholders(template: string): string[] {
	return Array.from(template.matchAll(/\{(\w+)\}/g), (match) => match[1] ?? '').sort();
}

describe('i18n', () => {
	it('resolves Obsidian language codes to UI locales', () => {
		expect(resolveLocale('zh')).toBe('zh');
		expect(resolveLocale('zh-TW')).toBe('zh');
		expect(resolveLocale('zh_CN')).toBe('zh');
		expect(resolveLocale('zh-Hans')).toBe('zh');
		expect(resolveLocale('en')).toBe('en');
		expect(resolveLocale('en-GB')).toBe('en');
		expect(resolveLocale('ja')).toBe('en');
		expect(resolveLocale(null)).toBe('en');
		expect(resolveLocale(undefined)).toBe('en');
		expect(resolveLocale('  ZH-cn ')).toBe('zh');
	});

	it('keeps Chinese and English dictionaries in sync', () => {
		const enKeys = Object.keys(en).sort();
		const zhKeys = Object.keys(zh).sort();
		expect(zhKeys).toEqual(enKeys);
		for (const key of enKeys as MessageKey[]) {
			expect(zh[key].trim().length).toBeGreaterThan(0);
			expect(placeholders(zh[key])).toEqual(placeholders(en[key]));
		}
	});

	it('translates keys and interpolates parameters', () => {
		expect(translate('en', 'settings.addMarker')).toBe('Add Marker');
		expect(translate('en', 'settings.resetDefaults')).toBe('Reset to Defaults');
		expect(translate('en', 'settings.editPresets')).toBe('Edit Presets');
		expect(translate('en', 'settings.exportConfig')).toBe('Export Config');
		expect(translate('en', 'settings.importConfig')).toBe('Import Config');
		expect(translate('en', 'settings.copyJson')).toBe('Copy JSON');
		expect(translate('en', 'settings.downloadJson')).toBe('Download File');
		expect(translate('en', 'settings.importFile')).toBe('Import File');
		expect(translate('en', 'settings.testerTitle')).toBe('Match tester');
		expect(translate('en', 'settings.caseSensitive')).toBe('Case sensitive');
		expect(translate('zh', 'settings.addMarker')).toBe('添加标记');
		expect(translate('zh', 'settings.exportConfig')).toBe('导出配置');
		expect(translate('zh', 'settings.testerTitle')).toBe('匹配测试');
		expect(translate('zh', 'settings.caseSensitive')).toBe('区分大小写');
		expect(translate('zh', 'settings.importFile')).toBe('从文件导入');
		expect(translate('en', 'command.nextMarker')).toBe('Jump to next marker');
		expect(translate('en', 'command.previousMarker')).toBe(
			'Jump to previous marker'
		);
		expect(translate('en', 'command.insertMarker')).toBe('Insert marker…');
		expect(translate('en', 'command.wrapAsMarker')).toBe(
			'Wrap selection as marker…'
		);
		expect(translate('en', 'menu.wrapAsMarker')).toBe('Wrap as marker…');
		expect(translate('en', 'menu.insertMarker')).toBe('Insert marker…');
		expect(translate('zh', 'command.insertMarker')).toBe('插入标记…');
		expect(translate('zh', 'command.confirmWrap')).toBe('包装');
		expect(translate('en', 'tree.title')).toBe('Marker Tree');
		expect(translate('en', 'tree.allTypes')).toBe('All Types');
		expect(translate('en', 'tree.allFolders')).toBe('All Folders');
		expect(translate('en', 'tree.allTags')).toBe('All Tags');
		expect(translate('en', 'tree.scopeNote')).toBe('Note');
		expect(translate('en', 'tree.scopeVault')).toBe('Vault');
		expect(translate('zh', 'tree.scopeNote')).toBe('当前笔记');
		expect(translate('zh', 'tree.scopeVault')).toBe('全库');
		expect(
			translate('en', 'tree.scanning', { done: 3, total: 9 })
		).toBe('Scanning 3/9');
		expect(
			translate('zh', 'tree.showMore', { count: 5 })
		).toBe('显示更多（5）');
		expect(
			translate('en', 'settings.deletedMarker', { name: 'Task' })
		).toBe('Deleted marker “Task”.');
		expect(
			translate('zh', 'settings.deletedMarker', { name: '任务' })
		).toBe('已删除标记“任务”。');
		expect(interpolate('{a} + {b}', { a: 1, b: 2 })).toBe('1 + 2');
		expect(interpolate('{missing} stays', {})).toBe('{missing} stays');
		expect(interpolate('no params')).toBe('no params');
	});

	it('builds bilingual marker search aliases without duplicates', () => {
		const aliases = buildMarkerAliases({
			name: 'Task',
			keywords: ['TODO:', 'todo:'],
			preset: false,
		});
		expect(aliases[0]).toBe('Task');
		expect(aliases).toContain('TODO:');
		expect(aliases).toContain('自定义标记');
		expect(aliases).toContain('custom marker');
		const lowered = aliases.map((alias) => alias.toLowerCase());
		expect(new Set(lowered).size).toBe(lowered.length);
		expect(buildMarkerAliases({ name: 'X', keywords: [], preset: true })).toContain(
			'预设'
		);
		expect(buildMarkerDescription({ keywords: ['TODO:', 'TBD:'] })).toBe(
			'TODO: · TBD:'
		);
		expect(buildMarkerDescription({ keywords: [] })).toBe('');
		expect(
			buildSectionAliases(
				[{ name: 'Task', keywords: ['TODO:'] }],
				['Add Marker']
			)
		).toEqual(
			expect.arrayContaining(['Add Marker', 'Task', 'TODO:', '预设'])
		);
	});
});
