import { useIsMobile } from '../canvas/hooks/useIsMobile';
import { useCanvasActions } from '../canvas/values';
import { cn } from '../lib/utils';
import type { NodeData } from './NodeData';

/** The node, if it opens: a composite, or a primitive with a gate-level reference build. */
export function opening(data: NodeData): NodeData | undefined {
  return data.isComposite || data.hasReference ? data : undefined;
}

/**
 * Opens a node, as double-clicking it does. It shows while the node is hovered
 * or selected, and always on touch, where there is no hover and a double-tap
 * zooms. The node's root carries `group/node` for the hover.
 */
export function OpenButton({ node, selected }: { node: NodeData; selected?: boolean }) {
  const { open } = useCanvasActions();
  const touch = useIsMobile();
  if (!open) return null;
  return (
    <button
      type="button"
      data-open-button
      onClick={() => open(node)}
      title="Open (or double-click)"
      aria-label={`Open ${node.label || node.componentRef}`}
      className={cn(
        // Hidden while its level zooms (`canvas/reveal.ts`).
        '[[data-zooming]_&]:invisible nodrag absolute -top-2.5 -right-2.5 z-10 rounded-full bg-blue-500 px-2 py-0.5 text-[10px] font-medium text-white shadow-sm transition-opacity hover:bg-blue-400 focus-visible:opacity-100',
        selected || touch
          ? 'pointer-events-auto opacity-100'
          : 'pointer-events-none opacity-0 group-hover/node:pointer-events-auto group-hover/node:opacity-100',
      )}
    >
      open
    </button>
  );
}
