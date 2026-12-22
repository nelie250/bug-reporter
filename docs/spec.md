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

- [ ] Captures the visible area without the hover overlay.
- [ ] Marks the element correctly at 100%, 125% and 150% display scaling.
- [ ] Shows a clear message on pages Chrome does not allow.

### M3: Report form

- [ ] Required fields, keyboard access and useful error messages.
- [ ] A draft survives closing the form.
- [ ] The tester can remove the screenshot or any technical detail.

### M4: GitHub issue

- [ ] The tester saves an `owner/repository` for each site.
- [ ] Opens a correct Markdown issue. Page text cannot break the formatting.
- [ ] Long reports are shortened with a visible note.
- [ ] If copying the screenshot fails, the tester can download it.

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

## Not in v1

Video recording, network logs, accounts, a server, Jira, Firefox and AI summaries.
