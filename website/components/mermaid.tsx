import { useId } from 'react';
import { render } from 'pele';

/** Draws the diagram while the website is built, so that a reader loads a picture and no script. */
export function Mermaid({ chart }: { chart: string }) {
  const id = useId();
  const wide = render(chart, { idPrefix: id });
  const narrow = render(chart, { idPrefix: `${id}narrow`, maxWidth: 320 });
  return (
    <figure className="@container my-6">
      <div className="diagram @max-[600px]:hidden" dangerouslySetInnerHTML={{ __html: wide.svg }} />
      <div className="diagram @min-[600px]:hidden" dangerouslySetInnerHTML={{ __html: narrow.svg }} />
    </figure>
  );
}
