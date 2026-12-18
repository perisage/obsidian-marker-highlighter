---
title: Region Edge Cases
tags:
  - test
  - edge-cases
  - regions
summary: "TODO: frontmatter marker should never be highlighted"
---

# Region Edge Cases

This note collects marker-like text that must be ignored by default and a few that must be counted.

## Visible Markers

TODO: This marker is plain body text and should be highlighted and counted.

NOTE: Markers inside headings are counted under their heading; see the next section.

## TODO: Marker In Heading

- [ ] TODO: A task list item should be counted normally.
- TASK: A list item marker is counted as well.

> NOTE: A marker inside a blockquote is still visible body text.

## Inline Code and Comments

Inline code such as `TODO: inline code example` and `FIXME: another inline example` should stay plain.

Comments should be invisible to the highlighter: <!-- TODO: HTML comment example --> and after the HTML comment this NOTE: visible marker is counted.

Obsidian comments behave the same way: %% TODO: Obsidian comment example %% and then TIP: this tip after the comment is counted.

A link with marker text [TODO: link text example](https://example.com) is treated as regular body text.

## Fenced Code

```ts
// TODO: inside a fenced code block
const FIXME = 'BUG: also inside a fenced code block';
```

~~~md
NOTE: inside a tilde fence
~~~

> ```md
> WARN: inside a fenced code block nested in a blockquote
> ```

## Indented Code

    // HACK: inside an indented code block
    const BUG = 'not counted';

## Math

Inline math $a^2 + b^2 = c^2$ is skipped, and so is $\text{TODO: inside inline math}$.

$$
\text{FIXME: inside display math}
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
$$

## Case and Boundary Checks

TODO: End-of-line marker after text is counted.
This line mentions t o d o split apart and does not match anything.
TODO:Two markers TODO: TODO: on the same line should both be found.
The word TODOIST is not a marker, and TODO without a colon is not matched either.

## Long Paragraph

NOTE: The remainder of this paragraph exists to exercise wrapping and scroll behavior. When a note contains long lines, the Marker Tree should open the note at the exact line and column of the chosen marker, and the editor should keep its scroll position stable while unrelated text is edited elsewhere in the same note. Additional filler text continues here so that the line is long enough to wrap on a narrow sidebar and still highlight the NOTE: marker in the middle of the sentence without shifting surrounding lines.
