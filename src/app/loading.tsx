export default function Loading() {
  return (
    <div className="space-y-6" aria-busy>
      <div className="h-16 w-72 animate-pulse rounded-lg bg-panel" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="panel h-96 animate-pulse" />
        ))}
      </div>
    </div>
  );
}
