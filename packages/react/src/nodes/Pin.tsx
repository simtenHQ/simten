/**
 * A node's port. On a canvas it's React Flow's `Handle`, which wires connect
 * to. Drawn as a picture off any canvas (`NodePicture`, in the parts strip),
 * it's the same dot with nothing behind it: a `Handle` reads the canvas's
 * store, and throws without one.
 */
import { Handle } from '@xyflow/react';
import { type ComponentProps, createContext, useContext } from 'react';

/** True while a node is drawn as a picture, not as part of a canvas. */
export const PictureContext = createContext(false);

export function Pin(props: ComponentProps<typeof Handle>) {
  const picture = useContext(PictureContext);
  if (!picture) return <Handle {...props} />;
  const { position, className, style, title } = props;
  // React Flow's own classes, so the dot is placed and drawn as a live one is.
  return (
    <div
      title={title}
      className={`react-flow__handle react-flow__handle-${position} ${className ?? ''}`}
      style={style}
    />
  );
}
