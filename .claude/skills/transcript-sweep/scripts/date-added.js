// Finder's "Date Added" of each file given, newest first: the time it was put in its folder.
// A rename inside the folder keeps it; a move into another folder sets it to now (tested
// 2026-12-26). Usage, from the repo root:
//   osascript -l JavaScript .claude/skills/transcript-sweep/scripts/date-added.js "<folder>"/*.pdf
// Prints "<date, UTC>\t<file name>" lines. Reads the file system only; nothing leaves the Mac.
ObjC.import('Foundation');
function run(argv) {
  return argv.map((p) => {
    const v = Ref();
    $.NSURL.fileURLWithPath(p).getResourceValueForKeyError(v, $.NSURLAddedToDirectoryDateKey, null);
    const d = v[0];
    return (d && !d.isNil() ? ObjC.unwrap(d.description) : '—') + '\t' + p.split('/').pop();
  }).sort().reverse().join('\n');
}
