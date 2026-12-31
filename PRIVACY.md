# Privacy Policy

**Effective:** 2026-12-31

## TL;DR

Simten is a developer tool. There are no accounts, no cookies and no advertising, and we don't sell anything. We count how people use the site and the game, to see where they get stuck, with analytics that store nothing on your device and never see your circuits. Circuit source reaches our storage only when you press Share or Fork. Your work otherwise stays in your browser.

The details are below so you don't have to take that on faith.

## What we collect

**Cloudflare access logs (IP address, user agent, URL).** Standard web-server logs, kept by Cloudflare for its default retention. We don't export, aggregate or sell them, and use them only to debug outages and abuse.

**Cloudflare Web Analytics (page views).** Cloudflare's privacy-first page counter: which pages are visited, from which referring site and country. It sets no cookies and doesn't identify you.

**Product analytics (PostHog, EU Cloud).** On simten.dev and app.simten.dev we record a fixed list of events, so we can see where people stop:

- page views
- In the game:
  - **Opening a level:** which level, how many you've solved, and whether you had saved code.
  - **Your first change to a level:** whether it was on the canvas, typed or pasted, and how long after opening. Sent once for each of those ways. Never the code.
  - **Leaving without passing:** how long you stayed, whether you'd changed the code, and how many times you'd submitted.
  - **Submitting:** passed, failed, or an error like code that doesn't compile. For a fail, the grader's reason, like a wrong output. Also which attempt it was, how many times you'd flipped a switch, and your time on the level.
  - **Passing:** attempts, time taken and gate count.
  - **Hints:** asking for one with the Help panel's button, and a hint being shown, whether you asked for it or it appeared after failed submissions.
  - **Resetting a level.**
  - **Adding a node from the Add node menu:** whether you picked it or dragged it onto the canvas, your time on the level, and whether it was inside a circuit you'd opened. Also which circuit from the menu, like `Nand` or `Mux2`, or just that it was one you wrote. Never its name.
  - **Editing the canvas:** a wire drawn or deleted, or a node deleted, with your time on the level and whether it was inside a circuit you'd opened.
  - **Opening a level's circuit from the map.**
  - **The welcome:** that it was shown, and which of its buttons you picked or that you closed it.
  - **A level's guide:** each step you reached, and closing it early, with the step.
  - **The bigger-screen notice:** that the game said it needs a bigger screen, and sending its link on by share sheet or copied. Never to whom.
  - **Links:** Discord on the map, in a level's header, in the Help panel or under the hint. GitHub on the bigger-screen notice.
- On simten.dev:
  - **Loading an example.**
  - **Sharing a circuit.**
  - **Exporting Verilog.**
  - **Importing Verilog:** how many files.
  - **Links:** to the game, the docs, a blog post, GitHub or Discord, with where on the page the link was, like the nav, the footer, the end of a blog post, the editor or a section of the homepage.
- On both:
  - **Opening a node to see inside it:** how deep, and where it was opened: in a level, on the map, in the editor or on another page, and which level.
  - **What was opened:** whether it was a built-in gate opened to show the gates it's made of, and whether its circuit is from the standard library.
  - **The circuit's name:** sent only for the standard library, like `HalfAdder`. A circuit you defined yourself is sent as `custom`.
- crashes in Simten's own code, with the error message and stack trace

Each event also carries the app it came from, whether it was opened from a home screen icon, your country (from Cloudflare, without your IP), and what PostHog's library records about the page by default: browser, operating system, screen and window size, language and timezone.

- **Referral tag:** on a page opened from a link with `?ref=`, events carry that tag. It's the host of the site you came from, like `news.ycombinator.com`, or a short name we put in our own links, like `reddit`. The tag is then taken out of the address bar.
- **Internal flag:** events from our own browsers, marked with `simten:analytics:internal` (below), carry a flag so we can leave them out of the numbers.

Events never include circuit source, node or wire names, or a share link's hash: URLs are cleaned in your browser before anything is sent, keeping only the page path and `utm_` campaign tags.

This analytics is cookieless. Nothing is stored on your device, and PostHog doesn't build a profile of you. To count unique visitors it hashes your IP address and browser with a salt that changes every day, then discards the IP, so a visit can't be linked to you or to your visits on other days. Events travel through simten.dev's own servers to PostHog's EU Cloud in Frankfurt. If your browser sends Do Not Track or Global Privacy Control, nothing is sent at all. Nor is anything sent from a browser run by automation software, such as a crawler or a test.

**Cloudflare Analytics Engine, share counts.** When a circuit is shared or a share is opened, we count it (`share_create` with the hash and source size, `share_read` with the hash), to size capacity and spot abuse. No IP or user agent is logged with it.

**Shared circuit source (Cloudflare KV).** Pressing Share in the editor, or Fork on a circuit, stores its source code under a hash of that code, so anyone with the link can open it on simten.dev or in an embed through embed.simten.dev. Source is at most 100 KB. Links don't expire, so an embedded circuit keeps working. Sharing is rate-limited (30 shares per IP per 60 seconds, and a site-wide daily cap).

## What we don't collect

- No accounts, logins, emails, OAuth or user records.
- No cookies.
- No advertising, tracking pixels, session replay or tracking across other sites.
- No telemetry from the MCP server (`@simten/mcp`). It runs entirely on your machine and doesn't phone home.
- No telemetry from the React components (`@simten/react`). They don't call back to simten.dev when used on other sites, and the embed page sends no analytics.
- No telemetry from the FPGA pipeline (`apps/synth`, `apps/verifier`) beyond Cloudflare's standard logs. Circuit source and Verilog sent to these services are processed and returned, not kept.

## What's stored on your device

Browser `localStorage` only, to keep your work and settings between visits. None of it leaves your device unless you share a circuit, and you can clear it in your browser's site settings.

On simten.dev:

- `theme`: light or dark.
- `simten:mcp-connection`: the token and port for reconnecting to your local MCP server.
- `simten:mcp-client`: which AI client you picked in the MCP install instructions.
- `simten:seen-run-pulse`: that you've pressed Run in the editor, so its first-run hint stops.

On app.simten.dev:

- `simten:game:progress`: the levels you've solved.
- `simten:game:drafts`: your code for each level.
- `simten:game:layouts`: where you dragged nodes on each level's canvas, and inside the circuits you opened there.
- `simten:game:onboarded`, `simten:game:intro-seen`, `simten:game:level-intros-seen`: that you've seen the welcome and intros, so they don't show again.

On both, only if you visit a page with `?analytics=internal` (we do, to leave our own visits out of the numbers):

- `simten:analytics:internal`: that this browser is ours. `?analytics=external` removes it.

No cookies of any kind.

## Third parties that may see your IP

- **Cloudflare**: hosts simten.dev and serves every request. See [Cloudflare's privacy policy](https://www.cloudflare.com/privacypolicy/).
- **PostHog**: receives the analytics events above, through our servers, and hashes and discards the IP as described. See [PostHog's privacy policy](https://posthog.com/privacy).
- **jsDelivr (`cdn.jsdelivr.net`)**: the editor loads the TypeScript compiler from jsDelivr for type checking in the browser, only when you open the editor. See [jsDelivr's privacy policy](https://www.jsdelivr.com/privacy-policy-jsdelivr-net).
- **esm.sh**: the sandbox loads any npm packages your circuit imports from esm.sh, only if your circuit has `import` statements. See [esm.sh](https://esm.sh).

We don't load Google Fonts, Google Analytics or any other Google service. Fonts are self-hosted.

## LLM data flow

The chat panel in the editor is a view over a connection to your **local Claude Code** (or other MCP client). Your messages and circuit code go from the panel to your local MCP client, which decides what to send to its configured LLM provider (Anthropic, OpenRouter and so on) under credentials *you* control. Simten has no servers in this loop, no shared API key and no access to that traffic.

## Data retention

- Cloudflare access logs: Cloudflare's defaults (days, not months).
- Cloudflare Web Analytics and Analytics Engine counts: kept by Cloudflare. They contain no personal data.
- PostHog analytics events: kept for our PostHog plan's retention period, then deleted. They contain no personal identifiers.
- Shared circuits in KV: kept until deleted (see below).

## Your rights (GDPR / CCPA)

Analytics events aren't linked to you, so there's nothing in them we could find, export or delete for you specifically.

To delete a shared circuit, email [privacy@simten.dev](mailto:privacy@simten.dev) with its link. Shares aren't tied to anyone, so we can't confirm who made one. We always remove shares that contain personal data or abusive content, and consider other requests case by case.

If you think we hold data about you that this page doesn't describe, email us and we'll look into it.

## Children

The service is not directed at children under 13. We don't knowingly collect data from them.

## Changes

We'll update the "Effective" date at the top when this changes. Material changes to data practices are also noted in the repository changelog.

## Contact

[privacy@simten.dev](mailto:privacy@simten.dev)

This file, [`PRIVACY.md`](https://github.com/simtenHQ/simten/blob/main/PRIVACY.md) in the simten repository, is the source of truth for <https://simten.dev/privacy>.
