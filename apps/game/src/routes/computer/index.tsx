/**
 * The campaign map: the front door and the only way in.
 *
 * Full-bleed under a thin header: the canvas needs the room, and a map that
 * scrolls inside a narrow column is a list with extra steps. There is no list
 * view; the map replaced it, so the campaign has one shape rather than two that
 * can disagree.
 *
 * Looking inside a level is a modal rather than a docked panel. A panel wide
 * enough to read a circuit in takes a third of the map, and one narrow enough
 * to be affordable renders the circuit too small to be worth opening.
 */

import { track } from '@simten/shared/analytics';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useState } from 'react';
import { useIsDesktop } from '../../components/DesktopOnly';
import { GitHubLink } from '../../components/GitHubLink';
import { HeaderBar } from '../../components/HeaderBar';
import { LevelDrilldown } from '../../components/LevelDrilldown';
import { LevelMap } from '../../components/LevelMap';
import ThemeToggle from '../../components/ThemeToggle';
import { firstUnsolved, LEVELS, LEVELS_BY_ID } from '../../game/levels';
import { isAutomated } from '../../game/newcomer';
import { type Drafts, isOnboarded, readDrafts, readProgress } from '../../game/storage';
import { MAP_URL } from '../__root';

export const Route = createFileRoute('/computer/')({
  head: () => ({ links: [{ rel: 'canonical', href: MAP_URL }] }),
  component: MapPage,
  staticData: { skipDefaultChrome: true },
});

/** Stable identity, so the first render does not invalidate the map's memos. */
const NOTHING_SOLVED: ReadonlySet<string> = new Set();
const NO_DRAFTS: Drafts = {};

function MapPage() {
  const [hovered, setHovered] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  /**
   * Saved state, read after mount rather than during render.
   *
   * This page server-renders, and unlike the editor its storage-derived state
   * is visible DOM: a solved level is a green card and a live wire. Reading in
   * an initialiser would render one thing on the server and another on the
   * client and lose the hydration argument. The map is honest for one frame
   * instead: nothing solved, everything available.
   *
   * Both records are read here so the drilldown gets its source without going
   * to storage itself. It mounts on hover, long after this, so the draft is
   * already in hand and it compiles the right circuit the first time rather
   * than compiling the reference answer and then replacing it.
   */
  const [solved, setSolved] = useState(NOTHING_SOLVED);
  const [drafts, setDrafts] = useState(NO_DRAFTS);

  useEffect(() => {
    setSolved(new Set(Object.keys(readProgress())));
    setDrafts(readDrafts());
  }, []);

  /**
   * A newcomer goes straight to their first level, where the tour welcomes
   * them and walks round the page. The map has no obvious first move for
   * someone who does not yet know what any of it is, and the tour explains it
   * in place. Desktop only: on a phone the level page is a notice, and the map
   * is the better thing to see.
   */
  const isDesktop = useIsDesktop();
  const navigate = useNavigate();
  useEffect(() => {
    // Normally the inline script in `__root.tsx` has already done this before
    // the map loaded. This catches what it cannot, such as client-side
    // navigation back to `/`.
    if (!isDesktop || isOnboarded() || isAutomated()) return;
    const first = firstUnsolved(new Set(Object.keys(readProgress()))) ?? LEVELS[0];
    void navigate({ to: '/computer/$levelId', params: { levelId: first.id }, replace: true });
  }, [isDesktop, navigate]);

  const onHoverLevel = useCallback((levelId: string) => setHovered(levelId), []);
  const onExpandLevel = useCallback((levelId: string) => {
    setExpanded(levelId);
    track('level_previewed', { level: levelId });
  }, []);
  const onCloseExpanded = useCallback(() => setExpanded(null), []);

  // While the inspector is open it wins, so sweeping the pointer across other
  // levels behind the modal cannot swap what is being inspected. Otherwise the
  // hovered level is mounted to warm its compile before it is asked for.
  // Solved levels only. The drilldown falls back to the reference answer when
  // the player has no draft, so mounting it for an unattempted level would
  // compile the solution and hand it over on a double-click. LevelMap hides the
  // badge for the same reason; this makes it structural rather than cosmetic,
  // and stops a hover compiling an answer nobody asked for.
  const activeId = expanded ?? hovered;
  const candidate = activeId ? LEVELS_BY_ID.get(activeId) : undefined;
  const level = candidate && solved.has(candidate.id) ? candidate : undefined;

  // Where "What is this?" replays the tour: the first level not yet solved,
  // or the first level once everything is.
  const tourLevelId = (firstUnsolved(solved) ?? LEVELS[0]).id;

  return (
    <div className="flex h-screen flex-col">
      <HeaderBar>
        <span className="text-sm text-muted-foreground">Build a computer</span>
        <div className="ml-auto flex items-center gap-3">
          {/* The tour needs a level page to walk round, so this opens one. Not on
              phones: level pages show the desktop-only notice below 768px (the
              same breakpoint as `md`), so the tour has nothing to show there. */}
          <Link
            to="/computer/$levelId"
            params={{ levelId: tourLevelId }}
            hash="tour"
            className="hidden text-sm text-muted-foreground no-underline hover:text-foreground md:inline"
          >
            What is this?
          </Link>
          <GitHubLink />
          <ThemeToggle />
        </div>
      </HeaderBar>

      <main className="min-h-0 flex-1">
        <LevelMap solved={solved} onHoverLevel={onHoverLevel} onExpandLevel={onExpandLevel} />
      </main>

      {level && (
        // Keyed so switching levels remounts rather than reusing the previous
        // circuit's compile slot and simulation state.
        <LevelDrilldown
          key={level.id}
          level={level}
          draft={drafts[level.id]}
          expanded={expanded === level.id}
          onCloseExpanded={onCloseExpanded}
        />
      )}
    </div>
  );
}
