// A message's HTML without its look: every attribute but a link's address goes,
// so a test can say what is in a message and in what order without repeating
// the inline styles that draw it (src/ui/email-html.ts; the styles themselves
// are checked in tests/email-look.test.ts).
export const bareHtml = (html: string): string => html.replace(/<([a-z][a-z0-9]*)((?:\s+[a-z-]+(?:="[^"]*")?)*)\s*>/g, (_m, tag: string, attrs: string) => `<${tag}${/\shref="[^"]*"/.exec(attrs)?.[0] ?? ''}>`);
/** The words alone, as a reader sees them run together. */
export const htmlWords = (html: string): string =>
  html
    .replace(/<(?:br|\/p|\/li|\/div|\/tr|\/td|\/th)>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&middot;/g, '·')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
