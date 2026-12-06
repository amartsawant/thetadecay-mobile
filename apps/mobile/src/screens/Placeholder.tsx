// A tab's empty state until its phase builds it. Says what will be here, with no sample data.
import type { ReactElement } from 'react';

export function Placeholder({
  title,
  coming,
  phase,
}: {
  title: string;
  coming: string;
  phase: number;
}): ReactElement {
  return (
    <section className="screen" aria-labelledby={`${title}-title`}>
      <h1 id={`${title}-title`}>{title}</h1>
      <div className="card">
        <p>{coming}</p>
        <p className="muted small">Arrives in Phase {phase}.</p>
      </div>
    </section>
  );
}
