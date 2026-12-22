# 001: Where the report form lives

- Status: Accepted
- Date: 2026-12-20
- Related: `docs/spec.md` (M1 element picker, M2 screenshot and details, M3 report form, M4 GitHub issue)

## Context

After the tester picks an element and the extension captures a screenshot, the
tester needs to fill in the report: title, steps, expected result, actual
result, severity, and a review of the technical details. The tester must be able
to remove the screenshot or any technical detail before creating the issue. The
form should be keyboard accessible, keep a draft if it is closed, and not be
broken by the page it describes.

The v1 manifest is limited to `activeTab`, `scripting` and `storage`, with no
host permissions. The location of the form affects permissions, page isolation,
state handoff, accessibility, and how easy the flow is to test.

## Options

### A. Extension page in a new tab

Open a page served from the extension origin (for example `/report.html`) with
`tabs.create`.

**Pros**

- Full tab width and height for the form, screenshot preview, and technical
  details.
- Completely isolated from the page's CSS, JavaScript, and CSP.
- Survives page navigation, reloads, and closing the popup.
- A normal document: standard focus, keyboard, screen-reader, and form
  behaviour.
- No permission beyond the v1 set.
- Easy to test on its own with Playwright.
- Consistent with the final step of the flow, which already opens GitHub in a
  new tab.

**Cons**

- The tester switches away from the page and cannot see it while writing
  steps.
- Picked element details and the screenshot must be handed off, for example
  through `storage.session` or a runtime message.
- Adds tab management: where the tab opens, and what happens after the issue is
  created.

### B. Side panel

Show the form in Chrome's side panel next to the page.

**Pros**

- The page stays visible while the tester writes steps and compares the
  screenshot.
- Isolated from page CSS and JavaScript.
- A normal document, so standard form and keyboard behaviour.
- Persistent while the tester moves around the site.

**Cons**

- Narrow width (roughly 300-400 px) is cramped for a screenshot and long
  multi-line fields.
- Requires the `sidePanel` permission, which is outside the v1 minimum; WXT
  also adds that permission automatically when a side panel entrypoint exists.
- Side panel availability and behaviour depend on the Chrome version and
  window state.
- State handoff is still needed.
- Harder to test than a normal tab.

### C. In-page shadow-root modal

Inject a modal into the page, inside a shadow root to isolate its CSS.

**Pros**

- The page remains visible behind the modal, giving the strongest context.
- Uses only `activeTab` and `scripting`.
- Shadow DOM stops page CSS from styling the form.

**Cons**

- Page JavaScript can still observe or interfere with events and focus.
- Needs a focus trap, scroll lock, Escape handling, `aria-modal`, and careful
  z-index handling.
- Page navigation or reload destroys the form and its draft.
- Native modal dialogs in the browser's top layer can cover it.
- Page CSP can affect style injection and must be handled deliberately.
- The modal covers the page, so it has to be hidden before taking a screenshot.
- Keyboard shortcuts and accessibility are harder to get right and to test.

## Comparison

| Criterion                | New tab (A) | Side panel (B) | Shadow-root modal (C)          |
| ------------------------ | ----------- | -------------- | ------------------------------ |
| Space for the form       | Full tab    | Narrow         | Viewport-sized overlay         |
| Page stays visible       | No          | Yes            | Yes, behind the modal          |
| Isolated from page CSS   | Yes         | Yes            | Yes, via shadow DOM            |
| Isolated from page JS    | Yes         | Yes            | No, page can still interfere   |
| Survives page navigation | Yes         | Yes            | No                             |
| Extra permission         | None        | `sidePanel`    | None                           |
| Screenshot preview       | Large       | Small          | Large, but covers the page     |
| Accessibility complexity | Low         | Low            | High (focus trap, scroll lock) |
| Testing complexity       | Low         | Medium         | High                           |

## Recommendation

**Use an extension page in a new tab for v1 (option A).**

It is the most robust and simplest option: full space for the form and
screenshot, complete isolation from the page, no new permissions, and normal
browser accessibility and testing behaviour. The main cost is the context
switch away from the page. We accept that trade-off for v1 and reduce it by
keeping the captured page URL and screenshot visible in the report tab and by
providing a link back to the page.

The side panel is the best option if testers later tell us that seeing the page
while writing is essential. It should be revisited after v1, when the extra
permission and narrow layout can be evaluated with real usage. The shadow-root
modal is rejected for v1 because page interference, navigation loss, top-layer
issues, and accessibility complexity make it the hardest option to make
reliable.

## Consequences

- M3 adds an extension page entrypoint for the report form and opens it from
  the extension flow.
- The picked element details and screenshot must be passed to the report page,
  for example through `storage.session` or a runtime message. That mechanism is
  decided in M2/M3.
- The manifest stays at `activeTab`, `scripting` and `storage`; no host
  permissions are needed for the form.
- Draft persistence can use extension storage so closing the form does not lose
  work.
- The form can be tested as a normal page in unit tests and in the M6 Playwright
  flow.

## Open questions

- After v1, should the side panel be offered as an alternative for testers who
  want the page visible?

## Resolved questions

- **Where the report tab opens (M2):** next to the tab being reported, as a new
  tab. The page stays open so the tester can go back to it.
- **How data reaches the report tab (M2, M3):** through `storage.session`. The
  background stores the capture (screenshot and details) under `draft`, and the
  report tab receives only the draft id in its URL. The tester's text and
  include/exclude choices are saved separately under `draftForm`, so the large
  screenshot is not rewritten on every keystroke.
- **How long drafts live (M3):** until Chrome closes, because `storage.session`
  is cleared then. There is one draft at a time: a new capture replaces the
  previous one and clears its form. Whether to clear the draft after the issue
  is created is decided in M4.
- **What happens after "Create issue" (M4):** the draft is kept, so the tester
  can copy text again if GitHub drops it or the tab is closed by mistake. The
  form records when an issue tab was opened, and the button becomes "Open
  GitHub again" with a note, so a second issue is a deliberate choice. A
  "Discard report" button (with a confirmation) deletes the capture and form.
- **Clipboard order (M4):** the screenshot is copied before the GitHub tab is
  opened, and the tab opens only after the copy succeeds or fails, because
  `navigator.clipboard.write` needs the report page to have focus.

## References

- `docs/spec.md`
- WXT entrypoints: https://wxt.dev/guide/essentials/entrypoints.html
- Chrome Side Panel API: https://developer.chrome.com/docs/extensions/reference/api/sidePanel
- Chrome `activeTab`: https://developer.chrome.com/docs/extensions/develop/concepts/activeTab
- MDN Shadow DOM: https://developer.mozilla.org/en-US/docs/Web/API/Web_components/Using_shadow_DOM
