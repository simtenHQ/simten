/**
 * What a phone gets instead of a level.
 *
 * A level is three resizable panels around a code editor, which a small
 * touchscreen cannot usefully show and cannot comfortably type into. Without
 * this the page still rendered: a cramped, unusable editor and no explanation,
 * which reads as broken rather than as not-for-this-device.
 *
 * The map still works on mobile, so this offers it rather than a dead end.
 */

import { ctaClick, track } from '@simten/shared/analytics';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { DESKTOP_QUERY } from './DesktopOnly';
import { GitHubMark } from './GitHubLink';
import { Logo } from './Logo';

export function MobileNotice({ level }: { level: string }) {
  // Both branches of `DesktopOnly` are mounted; this one only counts where it shows.
  useEffect(() => {
    if (!window.matchMedia(DESKTOP_QUERY).matches) track('desktop_only_shown', { level });
  }, [level]);
  return (
    <div className="flex min-h-dvh flex-col bg-gray-50 px-6 py-12 text-center dark:bg-[#111113]">
      <main className="flex flex-1 flex-col items-center justify-center">
        <div className="max-w-sm">
          {/* The brand rather than a monitor icon: this is the whole page for
              anyone arriving on a phone, so it has to say whose site it is.
              The heading already carries the "not on this device" part, and
              two icons above it read as clutter. Same lockup as `NotFound`. */}
          <Link
            to="/computer"
            className="mb-6 inline-flex items-center gap-2 text-foreground no-underline transition-colors hover:text-foreground/80"
            aria-label="Simten home"
          >
            <Logo size={24} />
            <span className="text-lg font-semibold tracking-tight">Simten</span>
          </Link>

          <h1 className="mb-2 text-xl font-semibold tracking-tight">This game needs a desktop</h1>
          <p className="mb-6 text-sm leading-relaxed text-muted-foreground">
            You play by wiring a circuit diagram, with its code beside it, and that needs a wider
            screen than a phone. Send it to yourself and pick it up on a laptop.
          </p>

          {/* Somewhere to go, for the one visitor who cannot do the thing the
              page is for. Most people on a phone will play later or not at
              all, so the first action is keeping the link: the share sheet
              sends it to their own laptop, notes or messages, and nothing
              about them reaches us. The map still works here. The star is
              for the developers who'd rather bookmark the repo. */}
          <div className="flex flex-col gap-2">
            <SendToSelf level={level} />
            <Link
              to="/computer"
              className="rounded-md border border-border bg-card px-4 py-2 text-sm font-medium no-underline transition-colors hover:bg-accent"
            >
              See the map
            </Link>
            <a
              href="https://github.com/simtenHQ/simten"
              target="_blank"
              rel="noopener noreferrer"
              onClick={ctaClick('github', 'desktop_only')}
              className="mt-2 inline-flex items-center justify-center gap-1.5 text-xs text-muted-foreground no-underline hover:text-foreground"
            >
              <GitHubMark />
              Or star it on GitHub
            </a>
            <div className="mt-2 text-xs text-muted-foreground">
              Read more at{' '}
              <a
                href="https://simten.dev"
                className="text-foreground underline-offset-2 hover:underline"
              >
                simten.dev
              </a>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

/**
 * Hands the level's link to the phone's share sheet, or copies it where there
 * is none. A cancelled share is not a send, so it isn't counted.
 */
function SendToSelf({ level }: { level: string }) {
  const [copied, setCopied] = useState(false);
  const send = async () => {
    const url = `${window.location.origin}/computer/${level}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Simten', text: 'Build a computer in your browser', url });
        track('link_sent', { level, method: 'share' });
      } catch {
        // Cancelled, or the sheet couldn't open: nothing was sent.
      }
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    track('link_sent', { level, method: 'copy' });
  };
  return (
    <button
      type="button"
      onClick={send}
      className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background transition-colors hover:bg-foreground/90"
    >
      {copied ? 'Link copied' : 'Send this to yourself'}
    </button>
  );
}
