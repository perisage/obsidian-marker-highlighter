export const en = {
	'common.cancel': 'Cancel',
	'common.close': 'Close',
	'common.undo': 'Undo',
	'common.listSeparator': ', ',

	'settings.headerDesc':
		'Highlight keywords in notes without changing the text. Each marker has its own name and keywords, background color, border, style preset, highlight area, match rule and left indicator.',
	'settings.versionTitle':
		'Loaded plugin version — fully reload Obsidian after updating plugin files',
	'settings.customTitle': 'Custom markers',
	'settings.customDesc':
		'Your own markers. Use Add Marker to create one at the top; drag the handle to reorder them; click Edit on a saved marker to change its configuration.',
	'settings.presetsTitle': 'Built-in presets',
	'settings.presetsDescUnlocked':
		'Editing unlocked — click Edit on a preset to change it, then click Save. Click Done to lock the presets again.',
	'settings.presetsDescLocked':
		'Locked: use each switch to enable or disable a preset. Click Edit Presets to enable per-preset editing.',
	'settings.expandSection': 'Expand section',
	'settings.collapseSection': 'Collapse section',
	'settings.addMarker': 'Add Marker',
	'settings.addMarkerAria': 'Add a new custom marker',
	'settings.resetDefaults': 'Reset to Defaults',
	'settings.resetDefaultsTitle': 'Restore all built-in presets',
	'settings.editPresets': 'Edit Presets',
	'settings.done': 'Done',
	'settings.lockPresetsTitle': 'Lock built-in presets',
	'settings.unlockPresetsTitle': 'Unlock built-in presets for editing',
	'settings.emptyCustom':
		'No custom markers yet. Click Add Marker to create one.',
	'settings.emptyPresets':
		'No built-in presets. Click Reset to Defaults above to restore them.',
	'settings.resetConfirmTitle': 'Reset built-in presets?',
	'settings.resetConfirmMessage':
		'This restores the built-in presets to their default names, keywords, styles, colors, borders and enabled state. Custom markers are kept. Review the impact below before confirming.',
	'settings.resetPreviewNoChanges':
		'The built-in presets already match the defaults; there are no preset changes to apply.',
	'settings.resetPreviewOverwrite': 'Overwritten or removed presets',
	'settings.resetPreviewRestore': 'Restored presets',
	'settings.resetPreviewRemovedKeywords':
		'Keywords removed because custom markers own them',
	'settings.resetPreviewSkippedPresets': 'Skipped presets',
	'settings.resetPreviewKeywordEntry': '{preset} · {keyword}',
	'settings.resetPreviewKeptCustom': 'Kept custom markers ({count})',
	'settings.resetPreviewNone': 'None',
	'settings.presetUpdateNotice':
		'Built-in preset definitions were updated in this version. Apply them with Reset to Defaults; custom markers are kept.',
	'settings.presetUpdateDismiss': 'Dismiss',

	'settings.exportConfig': 'Export Config',
	'settings.importConfig': 'Import Config',
	'settings.exportTitle': 'Export configuration',
	'settings.exportDesc':
		'Copy or download this versioned JSON file, then import it on another device or vault.',
	'settings.copyJson': 'Copy JSON',
	'settings.downloadJson': 'Download File',
	'settings.exportCopied': 'Exported configuration copied to clipboard.',
	'settings.exportCopyFailed':
		'Could not copy automatically. Select the text and copy it manually.',
	'settings.exportDownloaded': 'Configuration file downloaded.',
	'settings.exportFailed': 'Could not export the configuration file.',
	'settings.importModalTitle': 'Import configuration',
	'settings.importModalDesc':
		'Paste exported JSON below, or choose a configuration file.',
	'settings.importFile': 'Import File',
	'settings.importEmpty':
		'Paste the configuration JSON or choose a file first.',
	'settings.importTitle': 'Import configuration?',
	'settings.importConfirmLabel': 'Import',
	'settings.importDesc':
		'Importing replaces all current custom markers and built-in presets with the imported configuration. Review the changes below before confirming.',
	'settings.importNoChanges':
		'The imported configuration already matches the current markers; there are no changes to apply.',
	'settings.importDone': 'Imported {count} markers.',
	'settings.importReadError': 'Could not read the selected file.',
	'settings.importInvalidJson': 'The configuration is not valid JSON.',
	'settings.importInvalidFormat':
		'This is not a Marker Highlighter configuration export.',
	'settings.importUnsupportedVersion':
		'Unsupported configuration version {version}. This plugin supports version {supported}.',
	'settings.importInvalidEntry':
		'The configuration contains invalid marker entries.',
	'settings.importPreviewAdded': 'Added markers ({count})',
	'settings.importPreviewOverwritten': 'Overwritten markers ({count})',
	'settings.importPreviewRemoved': 'Removed markers ({count})',
	'settings.importPreviewRenamed': 'Name conflicts resolved ({count})',
	'settings.importPreviewRenamedEntry': '{from} → {to}',
	'settings.importPreviewDroppedKeywords':
		'Duplicate keywords removed ({count})',
	'settings.importPreviewKeywordEntry': '{marker} · {keyword}',
	'settings.importPreviewSkipped':
		'Skipped markers with no keywords left ({count})',
	'settings.importPreviewOrder': 'Marker order',
	'settings.importPreviewOrderChanged': 'Updated to match the file',

	'settings.dragReorderMarker': 'Drag to reorder marker',
	'settings.dragToReorder': 'Drag to reorder',
	'settings.name': 'Name',
	'settings.namePlaceholder': 'Task',
	'settings.nameClickEdit': 'Click Edit to rename this marker',
	'settings.presetLocked':
		'Preset locked — click Edit Presets to enable editing',
	'settings.lockedSuffix': ' · locked',
	'settings.save': 'Save',
	'settings.edit': 'Edit',
	'settings.saveMarker': 'Save this marker',
	'settings.editMarker': 'Edit this marker',
	'settings.enableMarker': 'Enable this marker',
	'settings.enabledClickDisable': 'Enabled — click to disable',
	'settings.disabledClickEnable': 'Disabled — click to enable',
	'settings.deleteMarker': 'Delete this marker',
	'settings.unsavedMarker': 'unsaved marker',
	'settings.discardMarkerTitle': 'Discard marker?',
	'settings.deleteMarkerTitle': 'Delete marker?',
	'settings.discardNewMarkerMessage':
		'Discard this new marker? It has not been saved yet.',
	'settings.deletePresetMessage':
		'Delete the built-in preset “{name}”? It will be removed from the preset list. You can undo this within 5 seconds.',
	'settings.deleteMarkerMessage':
		'Delete the marker “{name}”? Its highlight style will be removed. You can undo this within 5 seconds.',
	'settings.discard': 'Discard',
	'settings.delete': 'Delete',
	'settings.discardedUnsaved': 'Discarded unsaved marker.',
	'settings.deletedMarker': 'Deleted marker “{name}”.',

	'settings.keywords': 'Keywords',
	'settings.noKeywords': 'No keywords',
	'settings.noKeywordsYet': 'No keywords yet — add one below.',
	'settings.emptyKeywordChip': '(empty)',
	'settings.keywordEmptyError': 'Keyword cannot be empty.',
	'settings.keywordDuplicateOwn': 'Duplicate keyword in this marker.',
	'settings.keywordUsedNamed':
		'Keyword “{keyword}” is already used by marker “{name}”.',
	'settings.keywordUsedOther':
		'Keyword “{keyword}” is already used by another marker.',
	'settings.removeKeywordAria': 'Remove keyword {keyword}',
	'settings.removeKeywordTitle': 'Remove keyword',
	'settings.addKeywordPlaceholder': 'Add keyword…',
	'settings.add': 'Add',
	'settings.addKeywordAria': 'Add keyword',
	'settings.addKeywordTitle': 'Add keyword to this marker',
	'settings.keywordAlreadyInMarker':
		'Keyword “{keyword}” is already in this marker.',
	'settings.enterKeyword': 'Enter a keyword to add.',
	'settings.nameEmptyError': 'Enter a name for this marker.',
	'settings.nameDuplicateError':
		'Name “{name}” is already used by another marker.',
	'settings.keywordRequiredError': 'Add at least one keyword for this marker.',
	'settings.keywordEmptyEntryError':
		'Enter a keyword or remove the empty entry.',
	'settings.keywordDuplicatedError':
		'Keyword “{keyword}” is duplicated in this marker.',
	'settings.keywordWarning':
		'Keyword “{keyword}” does not end with “:” or another symbol, so it can also match ordinary prose containing “{keyword}” (case-insensitive by default). Add a trailing “:” or other symbol, or click Ignore if this is intentional.',
	'settings.addColon': 'Add Colon',
	'settings.addColonTitle': 'Append “:” to this keyword',
	'settings.ignore': 'Ignore',
	'settings.ignoreTitle': 'Keep this keyword as-is and hide this warning',

	'settings.style': 'Style',
	'settings.styleRealistic': 'Realistic',
	'settings.styleRounded': 'Rounded',
	'settings.stylePill': 'Pill',
	'settings.styleSquare': 'Square',
	'settings.cornerRadius': 'Corner radius',
	'settings.cornerRadiusAria': 'Corner radius in px',
	'settings.cornerRadiusTitle': 'Corner radius in px',
	'settings.fixedCorner': 'This style has a fixed corner shape',
	'settings.cornerRadiusShort': 'corner radius',
	'settings.background': 'Background',
	'settings.border': 'Border',
	'settings.borderWidthAria': 'Border width in px',
	'settings.borderWidthTitle': 'Border width in px (0 = no border)',
	'settings.borderWidthShort': 'border width',
	'settings.highlightArea': 'Highlight area',
	'settings.highlightAreaTitle':
		'How much of the text around the keyword is highlighted',
	'settings.scopeKeyword': 'Keyword only',
	'settings.scopeLine': 'Whole line',
	'settings.scopeParagraph': 'Whole paragraph',
	'settings.matchRule': 'Match rule',
	'settings.matchRuleAria': 'Keyword match rule',
	'settings.matchRuleTitle':
		'How the keyword is matched against note text',
	'settings.matchWord': 'Whole word',
	'settings.matchContains': 'Contains',
	'settings.matchLineStart': 'Line start only',
	'settings.caseSensitive': 'Case sensitive',
	'settings.caseSensitiveAria': 'Case-sensitive keyword matching',
	'settings.caseSensitiveTitle':
		'Only match keywords with the exact letter case configured (off by default)',
	'settings.leftIndicator': 'Left indicator',
	'settings.leftIndicatorAria': 'Left indicator style',
	'settings.leftIndicatorTitle':
		'Line-start bar marks only the matched line; left border runs along the whole highlighted area',
	'settings.indicatorNone': 'None',
	'settings.indicatorMarker': 'Line-start bar',
	'settings.indicatorLine': 'Left border',
	'settings.alsoMatchInside': 'Also match inside',
	'settings.regionCodeBlock': 'Code blocks',
	'settings.regionCodeBlockTitle': 'Match keywords inside fenced code blocks',
	'settings.regionInlineCode': 'Inline code',
	'settings.regionInlineCodeTitle':
		'Match keywords inside inline code spans',
	'settings.regionOptionAria': 'Also match inside {label}',

	'settings.testerTitle': 'Match tester',
	'settings.testerDesc':
		'Type sample text to preview which markers and keywords match, their keyword priority, and any duplicate or shadowed keywords. Uses the same matcher as the editor.',
	'settings.testerPlaceholder': 'Type sample text, e.g. TODO: fix this',
	'settings.testerInputAria': 'Sample text for the match tester',
	'settings.testerEmpty': 'Type some text above to see matches.',
	'settings.testerSummary': 'Matches: {count}',
	'settings.testerNoMatches': 'No matches.',
	'settings.testerPosition': 'Line {line}, column {column}',
	'settings.testerPriority': 'Priority {priority}',
	'settings.testerCaseBadge': 'Case-sensitive',
	'settings.testerConflictsTitle': 'Duplicate keywords',
	'settings.testerConflictDuplicate':
		'Keyword “{keyword}” in “{marker}” is ignored — it is already used by “{owner}”.',
	'settings.testerShadowedTitle': 'Shadowed matches',
	'settings.testerShadowed':
		'“{keyword}” in “{marker}” (priority {priority}) is hidden by “{winnerKeyword}” in “{winnerMarker}” at line {line}, column {column}.',

	'color.presetColors': 'Preset colors',
	'color.customColor': 'Custom Color…',
	'color.customColorAria': 'Custom color',
	'color.pickColor': 'Pick a color',
	'stepper.increase': 'Increase {label}',
	'stepper.decrease': 'Decrease {label}',
	'stepper.increaseTitle': 'Increase {label} by {step} (hold to repeat)',
	'stepper.decreaseTitle': 'Decrease {label} by {step} (hold to repeat)',

	'notice.undoLabel': 'Undo',
	'notice.undoAria': 'Undo delete marker',

	'tree.title': 'Marker tree',
	'tree.groupByHeading': 'Group by heading',
	'tree.groupByType': 'Group by marker type',
	'tree.refresh': 'Refresh marker tree',
	'tree.filterPlaceholder': 'Filter by type or keyword',
	'tree.filterAria': 'Filter markers',
	'tree.filterClear': 'Clear filter',
	'tree.filterNoMatches': 'No markers match the filter.',
	'tree.noActiveNote': 'No active Markdown note.',
	'tree.noMarkersEnabled': 'No markers enabled.',
	'tree.noMarkersInNote': 'No markers in this note.',
	'tree.noHeading': 'No heading',
	'tree.untitledHeading': '(Untitled heading)',
	'tree.countAria': '{name}, {count} markers',
	'tree.collapse': 'Collapse',
	'tree.expand': 'Expand',
	'tree.dragToReorder': 'Drag to reorder',
	'tree.reorderAria': 'Reorder {name}',
	'tree.reorderOptions': 'Reorder options',
	'tree.moveUp': 'Move up',
	'tree.moveDown': 'Move down',
	'tree.moveToTop': 'Move to top',
	'tree.moveToBottom': 'Move to bottom',
	'tree.movedUp': '{name} moved up, {index} of {total}',
	'tree.movedDown': '{name} moved down, {index} of {total}',
	'tree.movedTo': '{name} moved to {index} of {total}',

	'command.openMarkerTree': 'Open marker tree',
	'ribbon.openMarkerTree': 'Open marker tree',

	'search.customDesc': 'Manage your own markers, keywords and highlight styles.',
	'search.presetsDesc': 'Enable, disable or edit the built-in presets.',
	'search.markerAlias': 'marker',
	'search.customAlias': 'custom marker',
	'search.presetAlias': 'preset',
	'search.keywordAlias': 'keyword',
	'search.styleAlias': 'style color highlight',
	'search.addAlias': 'new marker create',
	'search.resetAlias': 'restore built-in presets default',
	'search.unlockAlias': 'edit presets lock unlock',
	'search.exportAlias': 'export configuration backup json',
	'search.importAlias': 'import paste configuration restore json',
	'search.testerAlias': 'match tester test preview keyword priority',
	'search.caseAlias': 'case sensitive uppercase lowercase exact',
} as const;

export type MessageKey = keyof typeof en;
