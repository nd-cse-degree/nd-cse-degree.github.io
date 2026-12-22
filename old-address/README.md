# This project has moved

**ND CSE Degree Requirement Progress Simulation** is now at:

- **The tool:** https://nd-cse-degree-check.github.io/
- **The course rules:** https://nd-cse-degree-check.github.io/courses.html
- **The code:** https://github.com/nd-cse-degree-check/nd-cse-degree-check.github.io

This repository only serves the page at the old address,
https://tjungnd.github.io/ND-CSE-Degree-Requirement-Progress-Simulation/. A student who used the tool
there has a record saved in their browser that only this address can read. The page gives it to them
as a file, which the new page loads ("Load a file"). Everyone else goes straight on to the new address.

## For whoever maintains this

- **Change it in the app's repository, not here.** The files and their tests are in its folder
  `old-address/` (`tests/old-address.test.ts`, `scripts/e2e/drive-old-address.mjs`). Then copy the
  folder's contents here: `index.html`, `courses.html`, `404.html`, `moved.js`, `moved.css`, this
  README and `.github/workflows/deploy.yml`. `LICENSE.md` stays as it is.
- **This repository is archived (read-only).** To change it: *Settings → Danger Zone → Unarchive*,
  push, wait for the `deploy` Action, archive it again. An archived repository keeps serving its page.
- **Do not take the page down lightly.** Once it is gone, a record still in a student's browser can no
  longer be saved to a file.
- **Publish no other website from the account `tjungND`.** Every GitHub Pages site of an account can
  read what students' browsers saved for the others.
