export default function ClassHubLoading() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-5">
      <div className="h-8 w-48 rounded-xl bg-[var(--card-bg)] border border-[var(--border-color)] animate-pulse" />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-20 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] animate-pulse"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[1, 2].map((i) => (
          <div
            key={i}
            className="h-44 rounded-2xl bg-[var(--card-bg)] border border-[var(--border-color)] animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}
