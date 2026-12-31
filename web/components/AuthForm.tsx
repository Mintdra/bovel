'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '@/lib/api';
import { notifyAuthChanged } from '@/lib/auth-events';
import type { User } from '@/lib/types';

const ERROR_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Email or password is incorrect.',
  EMAIL_IN_USE: 'An account with this email already exists.',
  REGISTRATION_DISABLED: 'Registration is currently disabled.',
};

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const router = useRouter();
  const isRegister = mode === 'register';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [registrationEnabled, setRegistrationEnabled] = useState(true);
  const [checkingConfig, setCheckingConfig] = useState(isRegister);

  useEffect(() => {
    if (!isRegister) {
      return;
    }
    let active = true;
    async function loadConfig() {
      try {
        const config = await apiFetch<{ registrationEnabled: boolean }>('/auth/config');
        if (active) {
          setRegistrationEnabled(config.registrationEnabled);
        }
      } catch {
        // default to enabled if the config cannot be read
      } finally {
        if (active) {
          setCheckingConfig(false);
        }
      }
    }
    void loadConfig();
    return () => {
      active = false;
    };
  }, [isRegister]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch<User>(isRegister ? '/auth/register' : '/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      notifyAuthChanged();
      router.push('/library');
      router.refresh();
    } catch (caught) {
      const apiError = caught as Error & { code?: string };
      setError(
        (apiError.code && ERROR_MESSAGES[apiError.code]) ||
          apiError.message ||
          'Something went wrong. Try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-md flex-1 px-6 py-14 sm:px-10">
      <p className="font-serif text-xl italic text-plum">
        {isRegister ? 'Your own shelf starts here.' : 'Welcome back to your shelf.'}
      </p>
      <h1 className="mt-2 font-serif text-4xl leading-tight text-spine-dark">
        {isRegister ? 'Create your account' : 'Sign in'}
      </h1>

      {isRegister && checkingConfig && (
        <p role="status" className="mt-6 text-sm text-ink-soft">
          Checking registration…
        </p>
      )}

      {isRegister && !checkingConfig && !registrationEnabled && (
        <div role="status" className="mt-6 border-y border-rule py-6">
          <p className="font-serif text-2xl text-ink">Registration is currently disabled.</p>
          <p className="mt-2 text-sm text-ink-soft">
            Already have an account?{' '}
            <Link
              href="/login"
              className="font-medium text-spine-dark underline underline-offset-4"
            >
              Sign in
            </Link>
            .
          </p>
        </div>
      )}

      {(!isRegister || (!checkingConfig && registrationEnabled)) && (
        <form onSubmit={handleSubmit} className="mt-6 border-y border-rule py-6">
          <label htmlFor="auth-email" className="block text-sm font-medium text-ink">
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-2 w-full border border-rule bg-white/60 px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
          />

          <label htmlFor="auth-password" className="mt-4 block text-sm font-medium text-ink">
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            required
            minLength={isRegister ? 8 : undefined}
            autoComplete={isRegister ? 'new-password' : 'current-password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-2 w-full border border-rule bg-white/60 px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum"
          />
          {isRegister && <p className="mt-1 text-xs text-ink-soft">At least 8 characters.</p>}

          {error && (
            <p role="alert" className="mt-4 border-l-2 border-alert pl-3 text-sm text-alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mt-6 w-full border border-spine bg-spine px-5 py-2 text-sm font-medium text-paper transition-colors hover:bg-spine-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum disabled:cursor-wait disabled:opacity-70"
          >
            {submitting
              ? isRegister
                ? 'Creating account…'
                : 'Signing in…'
              : isRegister
                ? 'Create account'
                : 'Sign in'}
          </button>

          <p className="mt-4 text-sm text-ink-soft">
            {isRegister ? (
              <>
                Already have an account?{' '}
                <Link
                  href="/login"
                  className="font-medium text-spine-dark underline underline-offset-4"
                >
                  Sign in
                </Link>
              </>
            ) : (
              <>
                First time here?{' '}
                <Link
                  href="/register"
                  className="font-medium text-spine-dark underline underline-offset-4"
                >
                  Create an account
                </Link>
              </>
            )}
          </p>
        </form>
      )}
    </main>
  );
}
