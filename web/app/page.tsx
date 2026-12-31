import { Suspense } from 'react';
import { connection } from 'next/server';
import { StatusView, type StatusState } from '@/components/StatusView';
import { getApiBaseUrl } from '@/lib/api';

async function fetchStatus(): Promise<StatusState> {
  await connection();
  const base = getApiBaseUrl();

  try {
    const readyResponse = await fetch(`${base}/ready`, { cache: 'no-store' });
    if (!readyResponse.ok) {
      let database = '';
      try {
        const body = (await readyResponse.json()) as { checks?: { database?: string } };
        database = body.checks?.database ?? '';
      } catch {
        // keep generic reason
      }
      return {
        status: 'not-ready',
        reason:
          database === 'unavailable' ? 'The database is unavailable.' : 'The app is not ready yet.',
      };
    }

    const meResponse = await fetch(`${base}/me`, { cache: 'no-store' });
    if (meResponse.status === 401) {
      return { status: 'ready', user: null };
    }
    if (!meResponse.ok) {
      return { status: 'not-ready', reason: 'The app service is not responding as expected.' };
    }

    const user = (await meResponse.json()) as { id: string; displayName: string };
    return { status: 'ready', user };
  } catch {
    return { status: 'not-ready', reason: 'Cannot reach the app service.' };
  }
}

async function StatusPanel() {
  const state = await fetchStatus();
  return <StatusView state={state} />;
}

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-6 py-12 sm:px-10 lg:px-14">
      <div className="grid w-full gap-12 lg:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.8fr)] lg:items-end">
        <section>
          <p className="font-serif text-xl italic text-plum sm:text-2xl">
            A private reading room and writing desk.
          </p>
          <h1 className="mt-3 font-serif text-[clamp(4rem,14vw,9rem)] leading-[0.82] tracking-[-0.04em] text-spine-dark">
            Bovel
          </h1>
          <p className="mt-8 max-w-lg text-lg leading-8 text-ink-soft">
            Read books from Project Gutenberg, keep a library of your own, and write novels on the
            same shelves.
          </p>
        </section>

        <Suspense fallback={<StatusView state={{ status: 'loading' }} />}>
          <StatusPanel />
        </Suspense>
      </div>
    </main>
  );
}
