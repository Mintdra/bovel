import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusView } from '../components/StatusView';

describe('StatusView', () => {
  it('shows a checking message while loading', () => {
    render(<StatusView state={{ status: 'loading' }} />);

    expect(screen.getByRole('status')).toHaveTextContent('Checking app status…');
  });

  it('shows the ready badge and local user when ready', () => {
    render(
      <StatusView
        state={{
          status: 'ready',
          user: { id: '00000000-0000-4000-8000-000000000001', displayName: 'Local Reader' },
        }}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Running — ready');
    expect(screen.getByText('Local Reader')).toBeInTheDocument();
    expect(screen.queryByText('Not ready')).not.toBeInTheDocument();
  });

  it('shows sign-in links when ready but signed out', () => {
    render(<StatusView state={{ status: 'ready', user: null }} />);

    expect(screen.getByRole('status')).toHaveTextContent('Running — ready');
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: 'create an account' })).toHaveAttribute(
      'href',
      '/register',
    );
  });

  it('shows the not-ready state with reason and hint, without success wording', () => {
    render(<StatusView state={{ status: 'not-ready', reason: 'The database is unavailable.' }} />);

    expect(screen.getByRole('status')).toHaveTextContent('Not ready');
    expect(screen.getByText('The database is unavailable.')).toBeInTheDocument();
    expect(screen.getByText(/reload this page/i)).toBeInTheDocument();
    expect(screen.queryByText('Running — ready')).not.toBeInTheDocument();
  });

  it('shows the unreachable service reason when not ready', () => {
    render(<StatusView state={{ status: 'not-ready', reason: 'Cannot reach the app service.' }} />);

    expect(screen.getByText('Cannot reach the app service.')).toBeInTheDocument();
  });
});
