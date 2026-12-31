'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { AUTH_CHANGED_EVENT, notifyAuthChanged } from '@/lib/auth-events';
import type { User } from '@/lib/types';

export function Nav() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadUser() {
      try {
        const me = await apiFetch<User>('/me');
        if (active) {
          setUser(me);
        }
      } catch {
        if (active) {
          setUser(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }
    void loadUser();
    const handleAuthChanged = () => {
      void loadUser();
    };
    window.addEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
    return () => {
      active = false;
      window.removeEventListener(AUTH_CHANGED_EVENT, handleAuthChanged);
    };
  }, []);

  async function handleLogout() {
    try {
      await apiFetch<void>('/auth/logout', { method: 'POST' });
    } catch {
      // clearing local state still signs the browser out of the UI
    }
    setUser(null);
    notifyAuthChanged();
    router.push('/login');
    router.refresh();
  }

  const linkClass =
    'text-ink-soft transition-colors hover:text-spine-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-plum';

  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5 sm:px-10 lg:px-14">
        <Link
          href="/"
          className="font-serif text-2xl leading-none tracking-tight text-spine-dark focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-plum"
        >
          Bovel
        </Link>
        <nav aria-label="Main" className="flex flex-wrap items-center gap-5 text-sm font-medium">
          <Link href="/search" className={linkClass}>
            Search
          </Link>
          <Link href="/library" className={linkClass}>
            Library
          </Link>
          <Link href="/write" className={linkClass}>
            Write
          </Link>
          {!loading && user && (
            <>
              <span className="text-ink-soft">{user.displayName}</span>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="border border-rule px-3 py-1 text-ink transition-colors hover:border-spine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
              >
                Sign out
              </button>
            </>
          )}
          {!loading && !user && (
            <>
              <Link href="/login" className={linkClass}>
                Sign in
              </Link>
              <Link
                href="/register"
                className="border border-spine px-3 py-1 text-spine-dark transition-colors hover:bg-spine hover:text-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
              >
                Create account
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
