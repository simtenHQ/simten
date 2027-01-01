/**
 * Privacy Policy page.
 *
 * Source of truth: /PRIVACY.md at the repository root. When that file
 * changes, mirror the changes here. The prose is duplicated rather than
 * MDX-imported to keep this route SSR-friendly and dependency-free.
 */

import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/privacy')({
  component: PrivacyPage,
  head: () => ({
    meta: [
      { title: 'Privacy Policy | Simten' },
      {
        name: 'description',
        content:
          "What Simten collects, what it doesn't, and why, in plain language: cookieless analytics, no accounts, no cookies.",
      },
    ],
  }),
});

function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 text-foreground">
      <header className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Privacy Policy</h1>
        <p className="mt-2 text-sm text-muted-foreground">Effective: 2026-12-31</p>
      </header>

      <Prose>
        <H2>TL;DR</H2>
        <p>
          Simten is a developer tool. There are no accounts, no cookies and no advertising, and we
          don&apos;t sell anything. We count how people use the site and the game, to see where they
          get stuck, with analytics that store nothing on your device and never see your circuits.
          Circuit source reaches our storage only when you press Share or Fork. Your work otherwise
          stays in your browser.
        </p>
        <p>The details are below so you don&apos;t have to take that on faith.</p>

        <H2>What we collect</H2>
        <p>
          <strong>Cloudflare access logs (IP address, user agent, URL).</strong> Standard web-server
          logs, kept by Cloudflare for its default retention. We don&apos;t export, aggregate or
          sell them, and use them only to debug outages and abuse.
        </p>
        <p>
          <strong>Cloudflare Web Analytics (page views).</strong> Cloudflare&apos;s privacy-first
          page counter: which pages are visited, from which referring site and country. It sets no
          cookies and doesn&apos;t identify you.
        </p>
        <p>
          <strong>Product analytics (PostHog, EU Cloud).</strong> On simten.dev and app.simten.dev
          we record a fixed list of events, so we can see where people stop:
        </p>
        <ul>
          <li>Page views</li>
          <li>
            In the game:
            <ul>
              <li>
                <strong>Opening a level:</strong> which level, how many you&apos;ve solved, and
                whether you had saved code.
              </li>
              <li>
                <strong>Your first change to a level, each way you make one:</strong> on the canvas,
                typed or pasted, and how long after opening. Never the code.
              </li>
              <li>
                <strong>Leaving without passing:</strong> how long you stayed, whether you&apos;d
                changed the code, and how many times you&apos;d submitted.
              </li>
              <li>
                <strong>Submitting:</strong> passed, failed, or an error like code that doesn&apos;t
                compile. For a fail, the grader&apos;s reason, like a wrong output, and for a wrong
                output which row or step it was and the value your circuit gave. Also which attempt
                it was, how many times you&apos;d flipped a switch, and your time on the level.
              </li>
              <li>
                <strong>Passing:</strong> attempts, time taken and gate count.
              </li>
              <li>
                <strong>Hints:</strong> asking for one with the Help panel&apos;s button, and a hint
                being shown, whether you asked for it or it appeared after failed submissions.
              </li>
              <li>
                <strong>Resetting a level.</strong>
              </li>
              <li>
                <strong>Adding a node from the Add node menu:</strong> whether you picked it or
                dragged it onto the canvas, your time on the level, and whether it was inside a
                circuit you&apos;d opened. Also which circuit from the menu, like <code>Nand</code>{' '}
                or <code>Mux2</code>, or just that it was one you wrote. Never its name.
              </li>
              <li>
                <strong>Editing the canvas:</strong> a wire drawn or deleted, or a node deleted,
                with your time on the level and whether it was inside a circuit you&apos;d opened.
              </li>
              <li>
                <strong>The clock controls:</strong> pressing play, pause, step or reset, or moving
                back and forward through the history, with the cycle it was on. Quick presses in a
                row count as one, with how many there were. For play and pause, the speed, and how
                long it ran.
              </li>
              <li>
                <strong>Opening a level&apos;s circuit from the map.</strong>
              </li>
              <li>
                <strong>The welcome:</strong> that it was shown, and which of its buttons you picked
                or that you closed it.
              </li>
              <li>
                <strong>A level&apos;s guide:</strong> each step you reached, and closing it early,
                with the step.
              </li>
              <li>
                <strong>The bigger-screen notice:</strong> that the game said it needs a bigger
                screen, and sending its link on by share sheet or copied. Never to whom.
              </li>
              <li>
                <strong>Links:</strong> Discord on the map, in a level&apos;s header, in the Help
                panel or under the hint. GitHub on the bigger-screen notice.
              </li>
            </ul>
          </li>
          <li>
            On simten.dev:
            <ul>
              <li>
                <strong>Loading an example.</strong>
              </li>
              <li>
                <strong>Sharing a circuit.</strong>
              </li>
              <li>
                <strong>Exporting Verilog.</strong>
              </li>
              <li>
                <strong>Importing Verilog:</strong> how many files.
              </li>
              <li>
                <strong>Links:</strong> to the game, the docs, a blog post, GitHub or Discord, with
                where on the page the link was, like the nav, the footer, the end of a blog post,
                the editor or a section of the homepage.
              </li>
            </ul>
          </li>
          <li>
            On both:
            <ul>
              <li>
                <strong>Opening a node to see inside it:</strong> how deep, where it was opened (in
                a level, on the map, in the editor or on another page, and which level), whether it
                was a built-in gate opened to show the gates it&apos;s made of, and whether its
                circuit is from the standard library.
              </li>
              <li>
                <strong>The circuit&apos;s name:</strong> sent only for the standard library, like{' '}
                <code>HalfAdder</code>. A circuit you defined yourself is sent as{' '}
                <code>custom</code>.
              </li>
            </ul>
          </li>
          <li>Crashes in Simten&apos;s own code, with the error message and stack trace</li>
        </ul>
        <p>
          Each event also carries the app it came from, whether it was opened from a home screen
          icon, your country (from Cloudflare, without your IP), and what PostHog&apos;s library
          records about the page by default: browser, operating system, screen and window size,
          language and timezone.
        </p>
        <ul>
          <li>
            <strong>Referral tag:</strong> on a page opened from a link with <code>?ref=</code>,
            events carry that tag. It&apos;s the host of the site you came from, like{' '}
            <code>news.ycombinator.com</code>, or a short name we put in our own links, like{' '}
            <code>reddit</code>. The tag is then taken out of the address bar.
          </li>
          <li>
            <strong>Internal flag:</strong> events from our own browsers, marked with{' '}
            <code>simten:analytics:internal</code> (below), carry a flag so we can leave them out of
            the numbers.
          </li>
        </ul>
        <p>
          Events never include circuit source, node or wire names, or a share link&apos;s hash: URLs
          are cleaned in your browser before anything is sent, keeping only the page path and{' '}
          <code>utm_</code> campaign tags.
        </p>
        <p>
          This analytics is cookieless. Nothing is stored on your device, and PostHog doesn&apos;t
          build a profile of you. To count unique visitors it hashes your IP address and browser
          with a salt that changes every day, then discards the IP, so a visit can&apos;t be linked
          to you or to your visits on other days. Events travel through simten.dev&apos;s own
          servers to PostHog&apos;s EU Cloud in Frankfurt. If your browser sends Do Not Track or
          Global Privacy Control, nothing is sent at all. Nor is anything sent from a browser run by
          automation software, such as a crawler or a test.
        </p>
        <p>
          <strong>Cloudflare Analytics Engine, share counts.</strong> When a circuit is shared or a
          share is opened, we count it (<code>share_create</code> with the hash and source size,{' '}
          <code>share_read</code> with the hash), to size capacity and spot abuse. No IP or user
          agent is logged with it.
        </p>
        <p>
          <strong>Shared circuit source (Cloudflare KV).</strong> Pressing Share in the editor, or
          Fork on a circuit, stores its source code under a hash of that code, so anyone with the
          link can open it on simten.dev or in an embed through embed.simten.dev. Source is at most
          100 KB. Links don&apos;t expire, so an embedded circuit keeps working. Sharing is
          rate-limited (30 shares per IP per 60 seconds, and a site-wide daily cap).
        </p>

        <H2>What we don&apos;t collect</H2>
        <ul>
          <li>No accounts, logins, emails, OAuth or user records.</li>
          <li>No cookies.</li>
          <li>No advertising, tracking pixels, session replay or tracking across other sites.</li>
          <li>
            No telemetry from the MCP server (<code>@simten/mcp</code>). It runs entirely on your
            machine and doesn&apos;t phone home.
          </li>
          <li>
            No telemetry from the React components (<code>@simten/react</code>). They don&apos;t
            call back to simten.dev when used on other sites, and the embed page sends no analytics.
          </li>
          <li>
            No telemetry from the FPGA pipeline (<code>apps/synth</code>, <code>apps/verifier</code>
            ) beyond Cloudflare&apos;s standard logs. Circuit source and Verilog sent to these
            services are processed and returned, not kept.
          </li>
        </ul>

        <H2>What&apos;s stored on your device</H2>
        <p>
          Browser <code>localStorage</code> only, to keep your work and settings between visits.
          None of it leaves your device unless you share a circuit, and you can clear it in your
          browser&apos;s site settings.
        </p>
        <p>On simten.dev:</p>
        <ul>
          <li>
            <code>theme</code>: light or dark.
          </li>
          <li>
            <code>simten:mcp-connection</code>: the token and port for reconnecting to your local
            MCP server.
          </li>
          <li>
            <code>simten:mcp-client</code>: which AI client you picked in the MCP install
            instructions.
          </li>
          <li>
            <code>simten:seen-run-pulse</code>: that you&apos;ve pressed Run in the editor, so its
            first-run hint stops.
          </li>
        </ul>
        <p>On app.simten.dev:</p>
        <ul>
          <li>
            <code>simten:game:progress</code>: the levels you&apos;ve solved.
          </li>
          <li>
            <code>simten:game:drafts</code>: your code for each level.
          </li>
          <li>
            <code>simten:game:layouts</code>: where you dragged nodes on each level&apos;s canvas,
            and inside the circuits you opened there.
          </li>
          <li>
            <code>simten:game:onboarded</code>, <code>simten:game:intro-seen</code>,{' '}
            <code>simten:game:level-intros-seen</code>: that you&apos;ve seen the welcome and
            intros, so they don&apos;t show again.
          </li>
        </ul>
        <p>
          On both, only if you visit a page with <code>?analytics=internal</code> (we do, to leave
          our own visits out of the numbers):
        </p>
        <ul>
          <li>
            <code>simten:analytics:internal</code>: that this browser is ours.{' '}
            <code>?analytics=external</code> removes it.
          </li>
        </ul>
        <p>No cookies of any kind.</p>

        <H2>Third parties that may see your IP</H2>
        <ul>
          <li>
            <strong>Cloudflare</strong>: hosts simten.dev and serves every request. See{' '}
            <ExternalLink href="https://www.cloudflare.com/privacypolicy/">
              Cloudflare&apos;s privacy policy
            </ExternalLink>
            .
          </li>
          <li>
            <strong>PostHog</strong>: receives the analytics events above, through our servers, and
            hashes and discards the IP as described. See{' '}
            <ExternalLink href="https://posthog.com/privacy">
              PostHog&apos;s privacy policy
            </ExternalLink>
            .
          </li>
          <li>
            <strong>
              jsDelivr (<code>cdn.jsdelivr.net</code>)
            </strong>
            : the editor loads the TypeScript compiler from jsDelivr for type checking in the
            browser, only when you open the editor. See{' '}
            <ExternalLink href="https://www.jsdelivr.com/privacy-policy-jsdelivr-net">
              jsDelivr&apos;s privacy policy
            </ExternalLink>
            .
          </li>
          <li>
            <strong>esm.sh</strong>: the sandbox loads any npm packages your circuit imports from
            esm.sh, only if your circuit has <code>import</code> statements. See{' '}
            <ExternalLink href="https://esm.sh">esm.sh</ExternalLink>.
          </li>
        </ul>
        <p>
          We don&apos;t load Google Fonts, Google Analytics or any other Google service. Fonts are
          self-hosted.
        </p>

        <H2>LLM data flow</H2>
        <p>
          The chat panel in the editor is a view over a connection to your{' '}
          <strong>local Claude Code</strong> (or other MCP client). Your messages and circuit code
          go from the panel to your local MCP client, which decides what to send to its configured
          LLM provider (Anthropic, OpenRouter and so on) under credentials <em>you</em> control.
          Simten has no servers in this loop, no shared API key and no access to that traffic.
        </p>

        <H2>Data retention</H2>
        <ul>
          <li>Cloudflare access logs: Cloudflare&apos;s defaults (days, not months).</li>
          <li>
            Cloudflare Web Analytics and Analytics Engine counts: kept by Cloudflare. They contain
            no personal data.
          </li>
          <li>
            PostHog analytics events: kept for our PostHog plan&apos;s retention period, then
            deleted. They contain no personal identifiers.
          </li>
          <li>Shared circuits in KV: kept until deleted (see below).</li>
        </ul>

        <H2>Your rights (GDPR / CCPA)</H2>
        <p>
          Analytics events aren&apos;t linked to you, so there&apos;s nothing in them we could find,
          export or delete for you specifically.
        </p>
        <p>
          To delete a shared circuit, email <Mail /> with its link. Shares aren&apos;t tied to
          anyone, so we can&apos;t confirm who made one. We always remove shares that contain
          personal data or abusive content, and consider other requests case by case.
        </p>
        <p>
          If you think we hold data about you that this page doesn&apos;t describe, email us and
          we&apos;ll look into it.
        </p>

        <H2>Children</H2>
        <p>
          The service is not directed at children under 13. We don&apos;t knowingly collect data
          from them.
        </p>

        <H2>Changes</H2>
        <p>
          We&apos;ll update the &ldquo;Effective&rdquo; date at the top when this changes. Material
          changes to data practices are also noted in the repository changelog.
        </p>

        <H2>Contact</H2>
        <p>
          <Mail />
        </p>
        <p className="text-sm text-muted-foreground">
          This page mirrors{' '}
          <ExternalLink href="https://github.com/simtenHQ/simten/blob/main/PRIVACY.md">
            PRIVACY.md
          </ExternalLink>{' '}
          in the simten repository, its source of truth.
        </p>
      </Prose>
    </article>
  );
}

function Mail() {
  return (
    <a
      href="mailto:privacy@simten.dev"
      className="text-foreground underline underline-offset-2 hover:text-foreground/80"
    >
      privacy@simten.dev
    </a>
  );
}

function Prose({ children }: { children: React.ReactNode }) {
  return <div className="space-y-4 leading-relaxed text-foreground/90">{children}</div>;
}

function H2({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mt-10 mb-3 text-xl font-semibold tracking-tight text-foreground">{children}</h2>
  );
}

function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-foreground underline underline-offset-2 hover:text-foreground/80"
    >
      {children}
    </a>
  );
}
