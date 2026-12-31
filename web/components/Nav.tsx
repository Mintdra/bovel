import Link from 'next/link';

export function Nav() {
  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-5 sm:px-10 lg:px-14">
        <Link
          href="/"
          className="font-serif text-2xl leading-none tracking-tight text-spine-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-plum"
        >
          Bovel
        </Link>
        <nav aria-label="Main" className="flex items-center gap-6 text-sm font-medium">
          <Link
            href="/search"
            className="text-ink-soft transition-colors hover:text-spine-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-plum"
          >
            Search
          </Link>
          <Link
            href="/library"
            className="text-ink-soft transition-colors hover:text-spine-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-plum"
          >
            Library
          </Link>
        </nav>
      </div>
    </header>
  );
}
