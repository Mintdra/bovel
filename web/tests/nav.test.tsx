import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Nav } from '../components/Nav';
import { AUTH_CHANGED_EVENT } from '../lib/auth-events';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Nav auth state', () => {
  it('shows sign-in links, then swaps to the user name when auth changes', async () => {
    let signedIn = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === '/api/me') {
          return signedIn
            ? jsonResponse({ id: 'u1', email: 'reader@example.com', displayName: 'reader' })
            : jsonResponse({ error: { code: 'UNAUTHENTICATED', message: 'Sign in.' } }, 401);
        }
        throw new Error(`Unexpected request: ${String(input)}`);
      }),
    );

    render(<Nav />);
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText('reader')).not.toBeInTheDocument();

    signedIn = true;
    act(() => {
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
    });

    expect(await screen.findByText('reader')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  });
});
