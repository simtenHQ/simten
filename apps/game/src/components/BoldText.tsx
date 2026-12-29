import { spansOf } from '../game/rich-text';

/**
 * `text` with each `**part**` in bold, for copy shown inside a paragraph (a
 * level's completion card). Line breaks are left to the paragraph's
 * `whitespace-pre-line`. Numbered lists are the guide card's alone: a list
 * can't sit inside a `<p>`.
 */
export function BoldText({ text }: { text: string }) {
  let at = 0;
  const parts = spansOf(text).map((span) => {
    const key = at;
    at += span.text.length + 2;
    return { ...span, key };
  });
  return (
    <>
      {parts.map((span) =>
        span.bold ? (
          <strong key={span.key} className="font-semibold text-foreground">
            {span.text}
          </strong>
        ) : (
          <span key={span.key}>{span.text}</span>
        ),
      )}
    </>
  );
}
