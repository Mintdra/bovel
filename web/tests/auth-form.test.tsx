import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthForm } from '../components/AuthForm';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

type Handler = (url: string, init?: RequestInit) => Promise<Response> | Response;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function mockFetch(handler: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    return handler(String(input), init);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  router.push.mockReset();
  router.refresh.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AuthForm', () => {
  it('signs in and redirects to the library', async () => {
    const fetchMock = mockFetch((url, init) => {
      if (url === '/api/auth/login' && init?.method === 'POST') {
        return jsonResponse({ id: 'u1', email: 'reader@example.com', displayName: 'reader' });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<AuthForm mode="login" />);
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'reader@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith('/library'));
    const loginCall = fetchMock.mock.calls.find(([url]) => String(url) === '/api/auth/login');
    expect(JSON.parse(String((loginCall?.[1] as RequestInit).body))).toEqual({
      email: 'reader@example.com',
      password: 'password123',
    });
  });

  it('shows a clear message for wrong credentials', async () => {
    mockFetch((url, init) => {
      if (url === '/api/auth/login' && init?.method === 'POST') {
        return jsonResponse(
          { error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } },
          401,
        );
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<AuthForm mode="login" />);
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'reader@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'wrongpassword' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect.');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('creates an account and redirects to the library', async () => {
    mockFetch((url, init) => {
      if (url === '/api/auth/config') return jsonResponse({ registrationEnabled: true });
      if (url === '/api/auth/register' && init?.method === 'POST') {
        return jsonResponse({ id: 'u1', email: 'new@example.com', displayName: 'new' }, 201);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<AuthForm mode="register" />);
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'new@example.com' } });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    await vi.waitFor(() => expect(router.push).toHaveBeenCalledWith('/library'));
  });

  it('shows registration closed when the setting is off', async () => {
    mockFetch((url) => {
      if (url === '/api/auth/config') return jsonResponse({ registrationEnabled: false });
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<AuthForm mode="register" />);

    expect(await screen.findByText('Registration is currently disabled.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
  });
});
