export function Skeleton({ label }: { label: string }) {
  return <span className="skeleton-line" role="status" aria-label={label} />;
}

type Layout = 'records' | 'settings' | 'graph' | 'cards' | 'logs' | 'article';

export function PageSkeleton({ label, layout = 'records' }: { label: string; layout?: Layout }) {
  return (
    <div className="page-skeleton" data-layout={layout} role="status" aria-label={label} aria-busy="true">
      {Array.from({ length: layout === 'cards' ? 6 : 4 }, (_, index) => (
        <div className="skeleton-row" key={index} aria-hidden="true">
          <span className="skeleton-icon" />
          <span className="skeleton-copy">
            <span />
            <span />
          </span>
          <span className="skeleton-control" />
        </div>
      ))}
    </div>
  );
}
