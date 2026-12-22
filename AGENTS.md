# Bug Reporter

A Chrome extension for testers. Click a page element, describe the problem, and
get a complete GitHub issue with a screenshot and technical details.

Read `docs/spec.md` before planning any feature.

## Stack

- WXT (Manifest V3), React, TypeScript strict
- Zod for data crossing a boundary (messages, storage)
- Vitest for pure logic, Playwright for the extension itself
- pnpm only

## Commands

- `pnpm dev`: run the extension in a development browser
- `pnpm compile`: type-check
- `pnpm lint`: lint the code
- `pnpm test`: unit tests (added in milestone 0)
- `pnpm build`: production build

## Structure

- `entrypoints/`: thin files only. Wire browser events to code in `lib/`.
- `lib/`: pure logic with no `browser.*` calls, so it can be unit tested.
- `components/`: React UI.
- `docs/`: spec and decision records.

## Rules

1. Work on one milestone at a time. Do not start the next one.
2. Plan first. Wait for my approval before editing files.
3. Ask before adding a dependency or an extension permission. Explain why it is needed.
4. Never request `<all_urls>` as a required permission.
5. Never collect input values, cookies, storage contents or request bodies.
6. Treat everything read from a page as untrusted. Never insert it as HTML.
7. Validate every message between content script, background and popup with Zod.
8. No `any`, no unchecked `as`, and no silenced lint or type errors.
9. Check current official docs for WXT and Chrome APIs instead of guessing.
10. I am learning. After each task, explain the key decisions in under 150 words
    and ask me one question that checks my understanding.
11. Every storage schema change must keep data saved by older versions
    loadable: give new fields a default, or migrate the old shape. Add a test
    that loads data in the previous version's shape.

## Done means

- `pnpm compile`, `pnpm lint`, `pnpm test` and `pnpm build` pass.
- New logic in `lib/` has tests, including failure cases.
- You list the manual steps I should try in the browser.
- You do not commit. I review the diff and commit it myself.
