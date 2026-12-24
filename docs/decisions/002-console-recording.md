# 002: How console recording works

- Status: Accepted
- Date: 2026-12-22
- Related: `docs/spec.md` (M5 console errors, Privacy, Known limitations)

## Context

Errors usually happen before the tester opens Bug Reporter. A script injected
after the click (as the picker is) cannot see them. Recording must therefore
start before the page's own code, which needs host access to the site. The
spec makes this opt-in per site, and AGENTS.md forbids `<all_urls>` as a
required permission and collecting input values, cookies, storage or request
bodies.

## Decision

- **Permissions.** `optional_host_permissions: ["https://*/*", "http://*/*"]`.
  The popup calls `permissions.request` for exactly the current origin, from
  the click. Nothing is granted at install.
- **Scripts.** The background registers two scripts per site with
  `scripting.registerContentScripts`, in one call: `console-relay.js` in the
  isolated world and `console-main.js` in the page's main world, both at
  `document_start`, `allFrames: false`, `persistAcrossSessions: true`. Ids
  are `bug-reporter-relay:<pattern>` and `bug-reporter-main:<pattern>`.
- **Exact origins only.** A pattern is registered only if its host has no
  `*`. Broad grants such as "On all sites" are ignored. A site turned on in the
  popup while broad access exists stays registered as long as that access
  covers it, because Chrome does not then list the site separately.
- **The background owns registration.** `permissions.onAdded`/`onRemoved`,
  `runtime.onStartup` and `runtime.onInstalled` run one reconciliation
  (`syncRecording`), and the popup's on/off requests go through the same
  serial queue, so two events never register the same id twice. It accepts
  on/off requests only from this extension's `popup.html`, checked by
  extension id and exact URL. That page is not web-accessible, so no website
  or content script can send as it.
- **Main world to relay.** A `CustomEvent` named `bug-reporter:console` on
  `window`, with a JSON string as `detail`, since objects do not cross worlds.
  The main script keeps its own references to `dispatchEvent`, `CustomEvent`,
  `JSON.stringify`, `Reflect.apply` and `Error` from `document_start`.
- **Trust.** Everything the relay receives is untrusted: size-checked,
  validated with Zod, redacted, shortened and capped at 20 errors. The relay
  answers `get-console-errors` only from this extension's background or popup
  (no `sender.tab`).
- **Reading errors.** At pick time the background calls
  `tabs.sendMessage(tabId, { type: 'get-console-errors' }, { frameId: 0 })`.
  No answer means recording was off. The popup uses the same message to tell
  "on" from "reload needed".
- **Turning off.** Unregister first, then `permissions.remove`. If Chrome
  keeps the access (broad grant), recording is still off.

## Consequences

- The main-world bundle has no extension APIs and no Zod (about 4 kB).
- Errors that happen before the page is reloaded are not seen.
- The page can read and fake the events; reports say what the page reported.
- DevTools may show `console-main.js` as the source of `console.error`
  messages unless extension scripts are on its ignore list.
- Logic lives in `lib/` (`recording.ts`, `console-capture.ts`,
  `console-relay.ts`, `console-buffer.ts`, `redact.ts`) and is unit tested;
  the entrypoints only pass browser calls in.

## References

- https://developer.chrome.com/docs/extensions/reference/api/scripting
- https://developer.chrome.com/docs/extensions/reference/api/permissions
- https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns
