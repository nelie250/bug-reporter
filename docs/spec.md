# Bug Reporter: v1 spec

## Problem

Writing a useful bug report is slow. Testers leave out the browser version,
the exact element or the console error, so developers cannot reproduce the bug.

## Users

- Tester: finds a bug and reports it.
- Developer: receives the GitHub issue and needs enough detail to reproduce it.

## Main flow

1. The tester opens the extension on a page and clicks "Report a bug".
2. The page enters pick mode. Hovering outlines an element; Escape cancels.
3. The tester clicks the broken element.
4. The extension captures a screenshot with the element marked.
5. A report form opens with technical details already filled in.
6. The tester adds a title, steps, expected result, actual result and severity.
7. The tester reviews everything, then clicks "Create issue".
8. A prefilled GitHub issue opens in a new tab. The screenshot is on the
   clipboard, ready to paste.

## What a report contains

- Title, steps, expected, actual, severity
- Page URL, with the query string and hash removed by default
- Element: CSS selector, tag, role, size and position
- Browser, operating system, viewport, pixel ratio, language
- Recent console errors, only on sites where recording is enabled
- Screenshot of the visible area

## Key decisions

### No GitHub token in v1

Open GitHub's "new issue" page with the fields in the URL. The user is already
signed in there, so the extension never stores a secret. Trade-off: the
screenshot must be pasted, and long reports must be shortened to fit the URL.

### Minimum permissions

Use `activeTab`, `scripting` and `storage`. Access to a page starts only when
the tester uses the extension on it.

### Console recording is opt-in per site

A script injected after the click cannot see errors that already happened.
The tester can therefore enable recording for one site. The extension then
requests access to that site only, and runs a small script there before the
page's own code. Keep the latest 20 errors and limit their length.

## Privacy

- Reports stay on the device until the tester creates the issue.
- Never collect input values, cookies, storage contents or request bodies.
- The screenshot may show private data, so the tester always sees it first and
  can remove it.
- The extension remembers which GitHub repository was used for each site
  (its origin, such as `https://shop.example`) in `storage.local`, so the
  mapping stays after Chrome restarts. It keeps the 100 most recent sites. No
  report text, screenshot or GitHub account data is stored there.
- Report drafts live in `storage.session` and are deleted when Chrome closes,
  when the tester discards the report, or when a new element is picked.

## Milestones

### M0: Foundation

Strict TypeScript, Vitest, lint, and a popup with one button.

- [x] `compile`, `test` and `build` pass.

### M1: Element picker

- [x] Hover outlines the element under the pointer, including after scrolling.
- [x] Click selects it without triggering the page's own click action.
- [x] Escape cancels and removes every trace from the page.
- [x] Page CSS cannot break the overlay (use a shadow root).
- [x] Selector generation is in `lib/` and tested, including duplicate elements.

### M2: Screenshot and details

- [x] Captures the visible area without the hover overlay.
- [x] Marks the element correctly at 100%, 125% and 150% display scaling.
- [x] Shows a clear message on pages Chrome does not allow.

### M3: Report form

- [x] Required fields, keyboard access and useful error messages.
- [x] A draft survives closing the form.
- [x] The tester can remove the screenshot or any technical detail.

### M4: GitHub issue

- [x] The tester saves an `owner/repository` for each site.
- [x] Opens a correct Markdown issue. Page text cannot break the formatting.
- [x] Long reports are shortened with a visible note.
- [x] If copying the screenshot fails, the tester can download it.

### M5: Console errors

- [ ] Recording can be turned on and off per site.
- [ ] Captures `console.error`, uncaught errors and unhandled rejections.
- [ ] The page's console still behaves normally.
- [ ] Turning it off also removes the site permission.

### M6: Release

- [ ] Playwright test of the full flow on a deliberately broken demo page.
- [ ] README with demo video, architecture diagram and privacy section.
- [ ] GitHub Actions runs type-check, tests and build.

## Known limitations

- Elements inside iframes are not supported. The picker only runs in the
  top-level document.
- Picking does not work on pages with an open native modal dialog (`<dialog>`
  opened with `showModal()`), because the dialog sits in the browser's top
  layer above the overlay.
- Repositories that turn off blank issues, or that only offer issue forms, may
  ignore the `?body=` in the link. The tester then sees an empty form or a
  template chooser and has to copy the text from the report tab by hand.
- The site-to-repository mapping is stored in `storage.local` (see Privacy).
  It is not synced between devices.
- Drafts do not survive a browser crash or restart, because `storage.session`
  is cleared then.

## Not in v1

Video recording, network logs, accounts, a server, Jira, Firefox and AI summaries.
