export default function SearchLoading() {
  return (
    <div className="max-w-7xl mx-auto px-4 py-6 space-y-5 animate-pulse">
      <div className="h-12 w-full rounded-2xl bg-surface" />
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="h-9 w-24 shrink-0 rounded-xl bg-surface" />
        ))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-60 rounded-2xl bg-surface" />
        ))}
      </div>
    </div>
  );
}
