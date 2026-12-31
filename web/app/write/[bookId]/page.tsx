import { Suspense } from 'react';
import { EditorClient } from '@/components/EditorClient';
import { RequireAuth } from '@/components/RequireAuth';

async function BookEditor({ params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params;
  return (
    <RequireAuth>
      <EditorClient bookId={bookId} />
    </RequireAuth>
  );
}

export default function WriteBookPage({ params }: { params: Promise<{ bookId: string }> }) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
          <p className="text-sm text-ink-soft">Loading editor…</p>
        </main>
      }
    >
      <BookEditor params={params} />
    </Suspense>
  );
}
