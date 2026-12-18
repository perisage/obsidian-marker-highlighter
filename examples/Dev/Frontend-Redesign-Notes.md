---
title: Frontend Redesign Notes
tags:
  - frontend
  - redesign
  - design-system
status: active
---

# Frontend Redesign Notes

## Overview

NOTE: The redesign keeps the existing navigation layout and only replaces the component library and typography scale.

PROGRESS: The component audit is roughly 60% complete; 34 of the planned 56 components have been reviewed.

WIP: The new token pipeline is wired into the local build, but dark-mode values still need a visual pass.

## Tasks

- [ ] TODO: Replace the legacy modal implementation with the accessible dialog component.
- [ ] TODO: Update the icon set to the 1.5px stroke variants and re-export the sprites.
- [ ] TBD: Decide whether to keep the old spacing scale for three legacy marketing pages or migrate them together.
- [ ] TASK: Document the migration path for teams still importing from `@ui/old`.
- [ ] REVIEW: Check focus rings on dark backgrounds with the accessibility team.
- [ ] TEST: Verify the new form controls at 200% browser zoom on Chrome and Safari.

## Known Issues

BUG: Dropdown menus inside the settings sheet close immediately on Safari when the sheet scrolls.

FIXME: The disabled state of the tertiary button has lower contrast than the WCAG threshold.

HACK: The theme switcher temporarily forces a re-render of the sidebar to pick up CSS variable overrides.

WARN: Do not remove the `legacy-bridge.css` layer until the marketing pages have been migrated.

## Decisions

Q&A: Why keep two button components during the transition? Because the new button ships with updated analytics attributes, while the old one is still referenced by 12 untranslated views.

NOTE: Toast notifications now stack from the bottom on mobile and from the top-right on desktop.

TIP: Use the `Token Preview` panel in the Storybook toolbar to compare light and dark tokens side by side.

DEPRECATED: The `oldColors` export from the theme package will be removed in the next major version.
