import { Suspense } from 'react';
import { ReaderClient } from '@/components/ReaderClient';
import { RequireAuth } from '@/components/RequireAuth';

async function BookReader({ params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  return (
    <RequireAuth>
      <ReaderClient bookId={bookId} />
    </RequireAuth>
  );
}

export default function BookPage({ params }: { params: Promise<{ bookId: string }> }) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
          <p className="text-sm text-ink-soft">Loading book…</p>
        </main>
      }
    >
      <BookReader params={params} />
    </Suspense>
  );
}
