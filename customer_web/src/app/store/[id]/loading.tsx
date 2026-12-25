export default function StoreLoading() {
  return (
    <div className="max-w-7xl mx-auto px-4 py-5 md:py-8 animate-pulse">
      <div className="rounded-3xl overflow-hidden bg-surface mb-6 h-48 sm:h-64 md:h-72" />
      <div className="flex gap-2 overflow-hidden mb-6">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-10 w-24 shrink-0 rounded-2xl bg-surface" />
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-32 rounded-2xl bg-card border border-subtle p-3 flex gap-3">
            <div className="w-24 h-24 rounded-xl bg-surface shrink-0" />
            <div className="flex-1 space-y-2 py-1">
              <div className="h-4 w-3/4 rounded bg-surface" />
              <div className="h-3 w-full rounded bg-surface" />
              <div className="h-4 w-1/3 rounded bg-surface mt-auto" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
