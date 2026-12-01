import Link from "next/link";

export default function NotFound() {
  return (
    <div className="panel mx-auto max-w-md p-10 text-center">
      <p className="num text-4xl font-semibold">404</p>
      <p className="mt-2 text-muted">That ticker or page hasn&apos;t been picked.</p>
      <Link href="/" className="btn btn-primary mt-6">Back to today&apos;s picks</Link>
    </div>
  );
}
