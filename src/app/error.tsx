"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="panel mx-auto max-w-lg p-8 text-center">
      <p className="text-lg font-medium">Something went wrong loading this page.</p>
      <p className="mt-2 text-sm text-muted">
        {error.message.includes("DATABASE_URL") || error.message.includes("database")
          ? "The database isn't reachable — check DATABASE_URL and run `npx prisma db push`."
          : "Please try again. If it persists, check the server logs."}
      </p>
      {error.digest && <p className="num mt-2 text-xs text-muted">ref {error.digest}</p>}
      <button onClick={reset} className="btn btn-primary mt-6">Retry</button>
    </div>
  );
}
