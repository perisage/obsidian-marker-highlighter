---
title: Theme and UI Review
tags:
  - design
  - ui
  - review
---

# Theme and UI Review

## Color Tokens

NOTE: All semantic colors are defined once and consumed through CSS custom properties.

REVIEW: The warning background only reaches 3.9:1 contrast against body text on the light theme.

WIP: The dark theme contrast table is being regenerated after the latest palette adjustment.

- [ ] TODO: Raise the warning text contrast to at least 4.5:1 on both themes.
- [ ] TODO: Document which tokens are safe to override per plugin.
- [ ] TBD: Choose between two accent shades for the primary action button.
- [ ] TEST: Check every semantic token in both themes with the contrast checker.

## Typography

FIXME: Code blocks use a slightly smaller line height than paragraph text, which makes mixed notes look uneven.

BUG: Long inline code strings overflow their block instead of wrapping in Reading view.

HACK: The sidebar title manually truncates after 40 characters because the old layout did not support ellipsis.

## Components

Q&A: Should destructive buttons always be filled red? Only in confirmation dialogs; elsewhere use the outlined danger style.

DEPRECATED: The rounded-square avatar style is no longer used in new screens.

INFO: Component previews live in the design sandbox vault.

TIP: Test new styles with both light and dark themes before sharing screenshots.

WARN: Do not hardcode hex colors in component styles; use semantic tokens.

CAUTION: Check focus styles after every token change, since focus rings use the accent color.
