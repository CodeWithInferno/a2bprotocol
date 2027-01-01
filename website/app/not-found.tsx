import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="[grid-area:main] p-8">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-2 text-fd-muted-foreground">
        Go to the <Link className="underline" href="/">start page</Link>, or use the search.
      </p>
    </main>
  );
}
