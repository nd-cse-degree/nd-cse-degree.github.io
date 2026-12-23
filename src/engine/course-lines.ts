// The lines of a course's cell, in the order the page draws them: its credit,
// then the Ph.D. qualifier, one mark to a line (DGS 2026-12-22). The course
// table draws this list and the tests that read every word of a line read it
// too, so neither can miss a line the other has.
import type { CourseLine, MarkedLine } from './types.ts';

export function courseCellLines(l: CourseLine): (MarkedLine & { of: 'Credit' | 'Qualifier' })[] {
  const lines = (of: 'Credit' | 'Qualifier', first: MarkedLine & { also?: MarkedLine[] }) => [first, ...(first.also ?? [])].map(({ mark, text }) => ({ of, mark, text }));
  return [...lines('Credit', l), ...(l.qualifier ? lines('Qualifier', l.qualifier) : [])];
}
