# Bug Reporter

[![CI](https://github.com/nelie250/bug-reporter/actions/workflows/ci.yml/badge.svg)](https://github.com/nelie250/bug-reporter/actions/workflows/ci.yml)

A Chrome extension for testers: click the broken element, describe the
problem, and get a complete GitHub issue with a marked screenshot, technical
details and the page's recent console errors.

<!-- Demo video: to be recorded. Replace this comment with the GIF or video. -->

> **Demo video:** coming soon.

![The picker outlining the broken "Place order" button on the demo page](docs/images/picker.png)

![The report page, filled in for the broken button](docs/images/report.png)

## Features

- **Element picker.** Hover to outline an element, click to pick it. The
  page's own click doesn't fire, and Escape cancels without leaving anything
  behind.
- **Marked screenshot.** The visible part of the page, with the picked element
  outlined in red.
- **Technical details.** Page URL (without query string or hash), CSS
  selector, tag, role, size and position, browser, operating system, viewport,
  pixel ratio and language.
- **Console errors, opt-in per site.** `console.error` calls, uncaught errors
  and unhandled promise rejections. Secrets and email addresses are hidden.
- **Report form.** Title, steps, expected result, actual result and severity,
  with keyboard access and clear error messages. A draft survives closing the
  tab.
- **You choose what to share.** Each detail, the screenshot and each console
  error has its own Include checkbox.
- **GitHub issue without a token.** Bug Reporter opens GitHub's "new issue"
  page with the title and Markdown body already filled in. The screenshot is
  copied to the clipboard for you to paste, with a download button if copying
  fails.

![Console errors in a report, with secrets and the email address hidden](docs/images/console-errors.png)

## Install from source

You need Node.js 24 and pnpm 12.

```bash
pnpm install
pnpm build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `.output/chrome-mv3` folder.
3. Pin Bug Reporter to the toolbar.

A release zip has the same files: unzip it and load the folder the same way.

## How to use it

1. Open the page with the bug and click the Bug Reporter toolbar button.
2. Click **Report a bug**, then click the broken element. Press Escape to
   cancel.
3. A report tab opens with the screenshot and details. Fill in the form and
   untick anything you don't want to share.
4. Enter the repository as `owner/repository` and click **Create issue**.
   GitHub opens with the issue filled in. Paste the screenshot from the
   clipboard, check the text, and submit.

**Console errors.** In the popup, click **Record console errors on this
site**, allow access to that one site, and reload the page. From then on,
reports from that site include its latest 20 errors. Turn it off in the
popup: that also removes the site access.

To try it, serve the demo page with
`python -m http.server 8000 --directory demo` and open
`http://localhost:8000`. Its **Place order** button is deliberately broken.

## Architecture

```mermaid
flowchart LR
  subgraph EXT["Extension"]
    Popup["Popup<br/>popup.html"]
    BG["Background<br/>service worker"]
    Report["Report page<br/>report.html"]
    Session[("storage.session<br/>capture and form draft")]
    Local[("storage.local<br/>repository per site")]
  end

  subgraph PAGE["Web page tab"]
    Picker["Picker<br/>isolated world"]
    Relay["Console relay<br/>isolated world"]
    Main["Console capture<br/>main world"]
  end

  GitHub["GitHub new-issue page"]

  Popup -->|"inject picker.js (activeTab)"| Picker
  Popup -->|"recording on / off"| BG
  BG -->|"register for one site"| Relay
  BG -->|"register for one site"| Main
  Main -->|"DOM event, JSON"| Relay
  Picker -->|"element-picked"| BG
  BG -->|"get-console-errors"| Relay
  BG -->|"screenshot + details"| Session
  BG -->|"open tab"| Report
  Report <--> Session
  Report <--> Local
  Report -->|"prefilled URL"| GitHub
```

### How data flows

1. The popup injects the picker into the current tab. The toolbar click gives
   it `activeTab` access to that tab only.
2. You pick an element. The picker sends its selector, position and page
   facts to the background. Every message is validated with Zod.
3. The background takes a screenshot of the visible tab, marks the element,
   and asks the console relay for recorded errors. No answer means recording
   is off.
4. It stores the capture in `storage.session` and opens the report page.
5. The report page saves your form as you type and builds the issue Markdown.
   It opens GitHub with that text in the URL.

Console recording is a separate path. Turning it on for a site registers two
scripts for that exact origin, run at `document_start`:

- **Capture script.** Runs in the page's own JavaScript world and reports
  errors with a DOM event.
- **Relay.** Runs in the extension's isolated world. It treats every event as
  untrusted: it validates, redacts and shortens it, and keeps the latest 20.

Page content is only ever shown as text, never inserted as HTML.

## Privacy

**What a report can contain:**

- what you type;
- the page URL without its query string or hash;
- the element's selector, tag, role and position;
- browser, operating system, viewport, pixel ratio and language;
- the screenshot;
- on sites where you turned recording on, recent error messages with their
  stack lines.

**What is never collected:**

- input values, cookies, local or session storage contents, request or
  response bodies, network logs, or any other console output;
- logged DOM elements: only their tag, id and classes are kept, never their
  text or values;
- secrets and email addresses in errors, which are replaced with `[redacted]`
  and `[email]`. This catches common shapes only, so read the errors before
  sharing them.

**Where data stays:**

- There is no server, no analytics and no GitHub token.
- The capture and the form draft live in `storage.session`. They are deleted
  when Chrome closes, when you discard the report, or when you pick a new
  element.
- The only data kept after Chrome closes is which repository you used for
  each site, in `storage.local`, for up to 100 sites.
- Nothing leaves your device until you click **Create issue**. Even then, the
  text goes only into the GitHub tab, where you decide whether to submit it.

**Permissions:**

| Permission                             | Why                                                                                                                                                             |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `activeTab`                            | Inject the picker and take the screenshot, only in the tab where you clicked the toolbar button.                                                                |
| `scripting`                            | Inject the picker, and register the console recording scripts for sites you turn on.                                                                            |
| `storage`                              | Keep the report draft for the session and the repository for each site.                                                                                         |
| `https://*/*`, `http://*/*` (optional) | Asked for one site at a time when you turn on console recording, because the capture script must run before the page's own code. Nothing is granted at install. |

There are no required host permissions. The release check fails if the
production manifest or zip contains anything beyond these.

## Testing

```bash
pnpm compile   # type-check the extension, the e2e tests and the scripts
pnpm lint
pnpm test      # unit and component tests (Vitest, jsdom)
pnpm e2e       # end-to-end tests (Playwright, headless)
```

- **Unit and component tests:** 774 tests in Vitest, covering the logic in
  `lib/` and the React components. They include hostile page text, redaction,
  stored drafts from older versions, and the console still behaving normally.
- **End-to-end tests:** Playwright loads the built extension into its bundled
  Chromium, headless, and drives the demo page:
  - picking the broken button opens a report with the screenshot, details and
    redacted console errors, and creating the issue builds the right GitHub
    URL;
  - Escape cancels the picker and leaves the page exactly as it was;
  - turning recording off means the next report has no errors.

  On failure, a trace and screenshots go to `test-results/`.

- **What the e2e tests can't cover**, so it stays a manual check:
  - Automation can't click Chrome's toolbar button or answer its permission
    prompt. The tests use a separate test build (`pnpm build:e2e`, written to
    `.output/chrome-mv3-e2e`) that adds `<all_urls>` host access, and start
    the picker with the same `scripting` call the popup makes.
  - The popup button itself, the `activeTab` grant and the permission prompt
    are therefore not tested end to end.
  - GitHub is never contacted: the test browser can't resolve `github.com`,
    and the test reads the issue URL from the tab.
- **Release check:** `pnpm zip && pnpm check:manifest` fails unless both
  `.output/chrome-mv3` and the zip hold the production manifest. That means
  exactly `activeTab`, `scripting` and `storage`, no `host_permissions`, no
  `<all_urls>`, and never the test build.
- **CI:** [GitHub Actions](.github/workflows/ci.yml) runs install, type-check,
  lint, tests, build, the release check and the e2e tests on every push and
  pull request. On failure it uploads the Playwright traces.

`pnpm screenshot:readme` regenerates the images in `docs/images` from the demo
page.

## Known limitations

- Elements inside iframes can't be picked, and console recording only covers
  the top-level frame.
- Picking doesn't work while a native modal `<dialog>` is open.
- Console recording works on `http` and `https` sites only. It only sees
  errors after you turned it on and reloaded the page.
- The page can see and fake the capture script's events, so errors in a
  report are what the page reported.
- DevTools may show `console-main.js` as the source of `console.error`
  messages.
- If site access is set to "On all sites", turning recording off stops the
  scripts, but Chrome may keep the access.
- Repositories that disable blank issues may ignore the prefilled text.
- Very long reports are shortened to fit GitHub's URL limit, with a visible
  note.
- Drafts don't survive a browser restart.

The full list is in [docs/spec.md](docs/spec.md#known-limitations).

## Design decisions

- [Spec](docs/spec.md): scope, privacy rules and milestones.
- [ADR 001: Where the report form lives](docs/decisions/001-report-form-location.md)
- [ADR 002: How console recording works](docs/decisions/002-console-recording.md)

Built with [WXT](https://wxt.dev), React, TypeScript, Zod, Vitest and
Playwright.
