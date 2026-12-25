export default function ItemLoading() {
  return (
    <div className="max-w-4xl mx-auto px-4 py-6 md:py-10 animate-pulse">
      <div className="h-5 w-28 rounded bg-surface mb-5" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8">
        <div className="aspect-square rounded-3xl bg-surface" />
        <div className="space-y-4 py-2">
          <div className="h-7 w-3/4 rounded bg-surface" />
          <div className="h-4 w-full rounded bg-surface" />
          <div className="h-4 w-2/3 rounded bg-surface" />
          <div className="h-10 w-32 rounded-xl bg-surface mt-4" />
          <div className="h-12 w-full rounded-2xl bg-surface mt-6" />
        </div>
      </div>
    </div>
  );
}
