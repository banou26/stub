/** The colour schemes FKN's Appearance offers, which the widget draws in. */
export type Scheme = 'light' | 'dark'

/**
 * The scheme the widget draws in: FKN's theme once Home tells a widget, and until then FKN's default, dark, whatever
 * the computer prefers. Home tells a widget nothing of its theme yet (WidgetInfo is `{ id, size }` up to @fkn/lib
 * 0.9.102), and a frame that followed the computer would be a white box in a dark Home on a computer set to light.
 * This is the one place a theme told by FKN plugs in: everything else follows `color-scheme` through light-dark().
 */
export const widgetScheme = (): Scheme => 'dark'
