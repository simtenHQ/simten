import { ctaClick } from '@simten/shared/analytics';
import { Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import { Container } from '@/components/Container';
import { Logo } from '@/components/Logo';
import { gameUrl } from '@/lib/game-url';

/**
 * Multi-column site footer used on every content page.
 *
 * Brand mark on the left, then three link columns: the way in (the game,
 * and the Discord for when you get stuck), things to read (with the RISC-V debugger as a showcase), and the
 * tools for developers (the editor, MCP, the code). One column on mobile, with the brand stacking
 * above the columns below lg. A divider and the © / legal row sit at the
 * bottom. Tool routes (/circuit, /cpu/rv32i) suppress this just like they
 * suppress the default SiteHeader.
 */

const headingClass = 'text-xs font-medium uppercase tracking-[0.15em] text-muted-foreground';
const linkClass =
  'text-base text-muted-foreground transition-colors hover:text-foreground sm:text-[15px]';

function Col({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className={headingClass}>{heading}</h3>
      <ul className="mt-5 space-y-3.5">{children}</ul>
    </div>
  );
}

/** External link with the trailing ↗ affordance. */
function ExtLink({
  href,
  onClick,
  children,
}: {
  href: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <li>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onClick}
        className={`group inline-flex items-center gap-1 ${linkClass}`}
      >
        {children}
        <ArrowUpRight
          className="size-3.5 text-muted-foreground/50 transition-colors group-hover:text-foreground"
          aria-hidden="true"
        />
      </a>
    </li>
  );
}

export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="border-t border-border bg-background">
      <Container className="py-16">
        <div className="flex flex-col gap-12 lg:flex-row lg:gap-16">
          {/* Brand */}
          <div className="lg:w-60 lg:shrink-0">
            <Link
              to="/"
              aria-label="Simten home"
              className="inline-flex items-center gap-2.5 text-foreground transition-colors hover:text-foreground/80"
            >
              <Logo size={28} />
              <span className="text-2xl font-semibold tracking-tight">Simten</span>
            </Link>
          </div>

          {/* Columns: 1 → 3 (sm) */}
          <div className="grid flex-1 grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-3">
            <Col heading="Build">
              <li>
                {/* Own subdomain, so a plain anchor, same tab, as in the nav. */}
                <a href={gameUrl()} onClick={ctaClick('game', 'footer')} className={linkClass}>
                  Start building
                </a>
              </li>
              {/* Through /discord, so the invite lives in one place. */}
              <ExtLink href="/discord" onClick={ctaClick('discord', 'footer')}>
                Discord
              </ExtLink>
            </Col>

            <Col heading="Read">
              <li>
                <Link to="/blog" className={linkClass}>
                  Blog
                </Link>
              </li>
              <li>
                <a href="/docs" className={linkClass}>
                  Docs
                </a>
              </li>
              <li>
                <Link to="/cpu/rv32i" className={linkClass}>
                  RISC-V debugger
                </Link>
              </li>
            </Col>

            <Col heading="Developers">
              <li>
                <Link to="/developers" className={linkClass}>
                  Overview
                </Link>
              </li>
              <li>
                <Link to="/circuit" className={linkClass}>
                  Circuit editor
                </Link>
              </li>
              <li>
                <a href="/docs/mcp-integration" className={linkClass}>
                  MCP server
                </a>
              </li>
              <ExtLink href="https://github.com/simtenHQ/simten">GitHub</ExtLink>
              <ExtLink href="https://www.npmjs.com/package/@simten/core">npm</ExtLink>
            </Col>
          </div>
        </div>

        {/* Bottom: © / legal */}
        <div className="mt-16 flex flex-col gap-4 border-t border-border pt-8 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {year} Simten · Open source, licensed under{' '}
            <a
              href="https://github.com/simtenHQ/simten/blob/main/LICENSE"
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-2 transition-colors hover:text-foreground hover:underline"
            >
              Apache-2.0
            </a>
          </p>
          <nav className="flex items-center gap-6">
            <Link to="/privacy" className="transition-colors hover:text-foreground">
              Privacy
            </Link>
            <Link to="/terms" className="transition-colors hover:text-foreground">
              Terms
            </Link>
          </nav>
        </div>
      </Container>
    </footer>
  );
}
