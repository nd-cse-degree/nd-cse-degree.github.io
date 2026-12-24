// The transcript previews' stylesheet, loaded with the transcript readers
// (2026-12-24, DGS: "make the app and the course site more lightweight"). Its
// rules draw nothing before a student has clicked Import and picked a file, so
// the first load does without them.
//
// Both change handlers (nd-upload.ts, external-upload.ts) wait for it together
// with the PDF reader's own files, inside the same try: when it cannot load, the
// row says what it says for a reader that could not, and offers the reload when
// a newer version replaced the page (app-updated.ts, DGS 2026-12-05).

let sheet: Promise<unknown> | undefined;

/** Resolves once the sheet is on the page. Asked once per page: Vite adds the
 * <link> on the first import() only and lets a later one pass without waiting,
 * so a second attempt after a failure would draw a preview with no styles. The
 * kept promise fails again instead — as a reader's own file does, which the
 * browser remembers as failed until the page is reloaded. */
export function previewStyles(): Promise<unknown> {
  return (sheet ??= import('../style-preview.css'));
}
