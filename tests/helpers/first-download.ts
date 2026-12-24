// Which source files a page's script brings with it: everything it reaches by a static
// import, which a visitor downloads whole before touching the page. An `import()` is not
// followed (it runs at a click), nor an import of types alone, which the build drops.
// The three guards on what loads when (first-download, request-emails and
// course-pages-download, 2026-12-24) walk with this one, on TypeScript's own parser: a
// search for the word “import” misses one written over several lines or in double quotes.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import ts from 'typescript';

export const ROOT = join(import.meta.dirname, '..', '..');

/** An import or a re-export that names types only, so that nothing of the file is loaded. */
function typesOnly(s: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(s)) return s.isTypeOnly || (s.exportClause !== undefined && ts.isNamedExports(s.exportClause) && s.exportClause.elements.length > 0 && s.exportClause.elements.every((e) => e.isTypeOnly));
  const clause = s.importClause;
  if (clause === undefined) return false; // import './x.ts': for what it does
  if (clause.isTypeOnly) return true;
  const names = clause.namedBindings;
  return clause.name === undefined && names !== undefined && ts.isNamedImports(names) && names.elements.length > 0 && names.elements.every((e) => e.isTypeOnly);
}

function staticImports(file: string): string[] {
  const out: string[] = [];
  for (const s of ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest).statements) {
    if (!(ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) || s.moduleSpecifier === undefined || !ts.isStringLiteral(s.moduleSpecifier) || typesOnly(s)) continue;
    const to = join(dirname(file), s.moduleSpecifier.text);
    if (s.moduleSpecifier.text.startsWith('.') && to.endsWith('.ts') && existsSync(to)) out.push(to);
  }
  return out;
}

/** Every source file that `entry` brings, each with the file that imports it (both from the
 * repository's root, as in 'src/ui/app.ts'). */
export function firstDownload(entry: string): Map<string, string> {
  const from = new Map([[entry, '']]);
  for (const file of from.keys()) {
    for (const to of staticImports(join(ROOT, file))) {
      const name = relative(ROOT, to);
      if (!from.has(name)) from.set(name, file);
    }
  }
  return from;
}

/** Of `files`, those the walk reached, with the file that brings each: `[]` when none did.
 * A file that is not there any more is an error, not an answer. */
export function broughtBy(from: ReadonlyMap<string, string>, files: readonly string[]): string[] {
  for (const f of files) if (!existsSync(join(ROOT, f))) throw new Error(`${f} is gone: name the file that replaced it here`);
  return files.filter((f) => from.has(f)).map((f) => `${f}, imported by ${from.get(f)}`);
}
