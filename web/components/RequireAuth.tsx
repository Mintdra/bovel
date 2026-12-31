'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { apiFetch } from '@/lib/api';
import type { User } from '@/lib/types';

export function RequireAuth({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<'checking' | 'ok' | 'signed-out'>('checking');

  useEffect(() => {
    let active = true;
    async function check() {
      try {
        await apiFetch<User>('/me');
        if (active) {
          setState('ok');
        }
      } catch {
        if (active) {
          setState('signed-out');
        }
      }
    }
    void check();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (state === 'signed-out') {
      router.replace('/login');
    }
  }, [router, state]);

  if (state === 'ok') {
    return <>{children}</>;
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10 sm:px-10 lg:px-14">
      <p role="status" className="text-sm text-ink-soft">
        Checking sign in…
      </p>
    </main>
  );
}
