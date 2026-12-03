# Contributing to Open Shop Manual

Thanks for helping. These are the rules for every repository in the organization. Each project
adds its own guide: for the manual itself, read
[cardata's CONTRIBUTING.md](https://github.com/openshopmanual/cardata/blob/main/CONTRIBUTING.md).

## Ways to help

- **Fill in a form.** The site's "add it", "photo wanted", "dead link?" and "report photo" links
  open a pre-filled issue form. No Git needed. Within the hour an importer checks it and either
  opens a pull request with your change, crediting you, or comments with what to fix.
- **Edit the files.** "Edit the source on GitHub" at the bottom of every page opens the right
  file. GitHub forks the repository and opens a pull request for you.
- **Check what's there.** Values marked *unverified* need someone to compare them with an owner's
  manual or service information and cite the page.

## What we accept

- **Your own words, photos and drawings.** Never copy text, photos or diagrams from Haynes,
  Chilton, AllData, Mitchell, factory service manuals or other websites, and don't trace their
  diagrams. Facts such as a torque value or a capacity are fine: cite where they came from.
- **Openly licensed material, with credit.** Photos from Wikimedia Commons or under CC BY,
  CC BY-SA or CC0 can be brought in with their credit and license. Anything else (all rights
  reserved, NC, ND) can be linked, not copied.
- **Sources for numbers.** A spec without a source stays *unverified*. *Verified* means a cited
  owner's manual, service manual or TSB, with the page.
- **No faces or licence plates** in photos, and nobody's personal details anywhere.
- **Safety first.** If something in the manual could hurt someone or damage a vehicle, report it
  with "Report a mistake" and say so: those are handled first.

## Licenses

Unless a repository says otherwise:

- **Content** (procedures, specs, photos, diagrams, code write-ups) is licensed under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- **Code** is licensed under the [MIT License](https://opensource.org/license/mit).

By contributing you confirm the work is yours to license, and you license it under these terms.
Each repository carries its own license files (GitHub doesn't apply an organization-wide license);
this repository's own files are CC BY-SA 4.0, see [LICENSE](LICENSE).

## How changes are accepted

- Every change arrives as a pull request, including the importer's.
- CI must pass: it validates every content file against the schemas and cross-references.
- A maintainer reviews and approves before merging. The importer never merges anything.
- Contributors are credited in the commit (`Co-authored-by`) and in the content's
  `contributors` list. Photo credits name the photographer.
- Maintainers may edit a pull request before merging it, and may close ones that copy material,
  can't be sourced or don't fit.

## Using AI tools

You may use them, but you are responsible for what you submit: check every value against the
source you cite, and don't submit text an AI produced from copyrighted manuals.

## Conduct

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
