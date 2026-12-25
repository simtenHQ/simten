/**
 * What the code panel shows around the editor on level 1: the strip it folds
 * to, and the line it opens with after the first pass. See `useCodePanel`.
 */

import { XIcon } from 'lucide-react';

/** Covers the folded panel; the editor stays mounted underneath it. */
export function CodeStrip({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title="Show the code"
      className="absolute inset-0 z-10 flex justify-center bg-background pt-4 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      <span style={{ writingMode: 'vertical-rl' }}>Code</span>
    </button>
  );
}

export function CodeMessage({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-2 border-b border-border bg-background px-3 py-2 text-sm text-foreground"
    >
      <p className="flex-1">Every wire you drew is real code. Here's yours.</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="rounded-xs text-muted-foreground hover:text-foreground"
      >
        <XIcon className="size-4" />
      </button>
    </div>
  );
}
