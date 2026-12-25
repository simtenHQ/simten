/**
 * The code panel beside the canvas, which on level 1 starts folded to a strip.
 *
 * A newcomer's first job is to drag two wires, so the canvas gets the room.
 * The editor stays mounted while folded, since wires drawn on the canvas are
 * written into it. The panel opens from the strip, by dragging the divider, or
 * by itself after the first pass, with a line saying what the code is. Once it
 * has been opened it stays open on later visits (`markCodeOpened`).
 */

import { usePanelRef } from '@simten/shared/primitives/resizable';
import { useCallback, useRef, useState } from 'react';
import { codeStartsCollapsed } from './onboarding';
import { markCodeOpened } from './storage';

/** The strip's width when folded. */
export const COLLAPSED_CODE_PX = 32;

/**
 * The panel's usual share of the row, in percent. Sizes go to the panel library
 * as strings: a bare number there means pixels, not a share.
 */
export const CODE_SIZE = 45;

export function useCodePanel(levelId: string) {
  const panel = usePanelRef();
  // Read once: storage is safe here because the level page never server-renders.
  const [startsCollapsed] = useState(() => codeStartsCollapsed(levelId));
  const [collapsed, setCollapsed] = useState(startsCollapsed);
  const collapsedNow = useRef(startsCollapsed);
  const [message, setMessage] = useState(false);

  const onResize = useCallback(
    (size: { inPixels: number }) => {
      const shut = size.inPixels <= COLLAPSED_CODE_PX + 1;
      collapsedNow.current = shut;
      setCollapsed(shut);
      if (!shut && startsCollapsed) markCodeOpened();
    },
    [startsCollapsed],
  );

  /** Unfold to the usual size. Does nothing when already open. */
  const open = useCallback(() => {
    if (collapsedNow.current) panel.current?.resize(`${CODE_SIZE}%`);
  }, [panel]);

  /** After a pass: unfold, and say what the code is, if it was still folded. */
  const showAfterPass = useCallback(() => {
    if (!collapsedNow.current) return;
    open();
    setMessage(true);
  }, [open]);

  return {
    panel,
    /** Whether the panel can fold at all: only where it starts folded. */
    collapsible: startsCollapsed,
    defaultSize: startsCollapsed ? `${COLLAPSED_CODE_PX}px` : `${CODE_SIZE}%`,
    collapsedSize: `${COLLAPSED_CODE_PX}px`,
    // Left unset while folded, so the canvas takes the rest of the row.
    canvasDefaultSize: startsCollapsed ? undefined : `${100 - CODE_SIZE}%`,
    // As a share: dragging the strip open past this unfolds it, short of it folds it back.
    minSize: '20%',
    collapsed,
    onResize,
    open,
    showAfterPass,
    message,
    dismissMessage: useCallback(() => setMessage(false), []),
  };
}
