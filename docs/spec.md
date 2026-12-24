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
the tester uses the extension on it. Console recording adds
`optional_host_permissions` for `https://*/*` and `http://*/*`: nothing is
granted at install, and the popup asks for one site at a time.

The end-to-end tests use a separate test build (`wxt build --mode e2e`,
written to `.output/chrome-mv3-e2e`) that adds `<all_urls>` host access,
because automation cannot click the toolbar button to grant `activeTab`, and
Chrome refuses `tabs.captureVisibleTab` with a single-site host permission.
`pnpm check:manifest` fails if that build ever reaches `.output/chrome-mv3`
or the release zip.

### Console recording is opt-in per site

A script injected after the click cannot see errors that already happened.
The tester can therefore enable recording for one site. The extension then
requests access to that site only, and runs a small script there before the
page's own code. Keep the latest 20 errors and limit their length.

How it works (details in `docs/decisions/002-console-recording.md`):

- Turning recording on asks Chrome for access to exactly the current origin,
  such as `https://shop.example/*`. The background then registers two
  scripts for that origin with `scripting.registerContentScripts`, at
  `document_start`, top frame only, kept across browser restarts: a capture
  script in the page's own world and a relay in the extension's isolated
  world.
- Scripts are only ever registered for exact origins. Broad access, such as
  "On all sites" chosen in `chrome://extensions`, never registers anything by
  itself; the popup then says "Site access is set to all sites; recording
  still only runs on sites you turn on here."
- The capture script reports `console.error` calls, uncaught errors and
  unhandled rejections to the relay. The page's console behaves as before.
- The relay treats everything from the page as untrusted: it validates it,
  redacts secrets and email addresses, shortens it (1,000 characters per
  message, 10 stack lines) and keeps the latest 20 errors.
- When the tester picks an element, the background asks the relay for its
  errors. The report shows each one with an Include toggle.
- Turning recording off removes both scripts first, then the site access.
  Removing the access in `chrome://extensions` also turns recording off.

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
- Console recording is off until the tester turns it on for a site. Console
  messages are written by the page and can contain anything it logs, which
  sits uneasily with "never collect input values". To limit that:
  - only error messages and stack lines are kept, never other console output,
    network data, cookies or storage;
  - logged objects are summarised without calling getters, and DOM elements
    are shown as their tag, id and classes only, never their text or values;
  - bearer tokens, JWTs, values named like secrets (`token=`, `password:`,
    `api_key` and similar) and email addresses are replaced with
    `[redacted]` or `[email]` before an error is kept;
  - query strings and hashes are removed from URLs in stack lines;
  - errors stay in the page's memory until a report is made, then in the
    draft like the rest of the report, and the tester can untick each one.
    Redaction is best effort: the tester must still read the errors before
    sharing them.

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

- [x] Recording can be turned on and off per site.
- [x] Captures `console.error`, uncaught errors and unhandled rejections.
- [x] The page's console still behaves normally.
- [x] Turning it off also removes the site permission.

### M6: Release

- [x] Playwright test of the full flow on a deliberately broken demo page.
- [x] README with architecture diagram and privacy section.
- [ ] Demo video in the README (to be recorded; a placeholder is in place).
- [x] GitHub Actions runs type-check, tests and build.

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
- Console recording only sees errors that happen after it was turned on and
  the page was reloaded. Tabs already open show "Reload the page to start
  recording."
- Console recording works on `http` and `https` sites only, not on `file://`
  pages, and only in the top-level frame, not in iframes.
- The page can see the capture script's events and can send fake ones. Errors
  in a report are what the page reported, not proof of what happened.
- Because `console.error` is wrapped, DevTools may show `console-main.js`
  instead of the page's own file as the source of a `console.error` message,
  unless DevTools hides extension scripts (Settings > Ignore list > "Content
  scripts injected by extensions"). The stack trace and the message itself are
  unchanged.
- Access granted in `chrome://extensions` counts as consent: if the tester
  allows a single site there, recording turns on for it as if it had been
  turned on in the popup.
- Broad access ("On all sites" or a wildcard domain) is never used to start
  recording; the tester still turns it on site by site in the popup.
- If site access is set to "On all sites", turning recording off stops the
  scripts, but Chrome may keep the access. The popup says so; the tester can
  change it in `chrome://extensions`.

## Not in v1

Video recording, network logs, accounts, a server, Jira, Firefox and AI summaries.
