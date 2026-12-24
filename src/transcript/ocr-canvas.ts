// Where the text reader draws a page, or a part of one, for the engine.

/** The drawing context of such a canvas, the same every time.
 *
 * Chrome draws with the graphics card or with the processor, by what the tab
 * has drawn before, and the two differ by a shade here and there: a scan read
 * after another one in the same tab came back with a course number or a title
 * read otherwise (transcript sweep 2026-12-24). `willReadFrequently` makes it
 * always the processor.
 *
 * Safari's engine, which every browser on an iPhone or iPad runs on, is left
 * as it is: it draws every canvas one way already, and its processor enlarges
 * print more coarsely — asked for it, one scan lost many of its rows.
 * Firefox reads the same either way. */
export function pageContext(canvas: HTMLCanvasElement, agent: string = globalThis.navigator?.userAgent ?? ''): CanvasRenderingContext2D | null {
  const safari = /AppleWebKit\//.test(agent) && !/Chrome\//.test(agent);
  return canvas.getContext('2d', safari ? undefined : { willReadFrequently: true });
}
