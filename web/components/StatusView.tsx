export type StatusState =
  | { status: 'loading' }
  | { status: 'ready'; user: { id: string; displayName: string } }
  | { status: 'not-ready'; reason: string };

export function StatusView({ state }: { state: StatusState }) {
  return (
    <aside aria-live="polite" className="border-l-4 border-spine bg-white/55 px-6 py-6 sm:px-7">
      <p className="text-sm font-medium tracking-wide text-ink-soft">App status</p>

      {state.status === 'loading' && (
        <p role="status" className="mt-2 font-serif text-3xl text-spine-dark">
          Checking app status…
        </p>
      )}

      {state.status === 'ready' && (
        <>
          <p role="status" className="mt-2 font-serif text-3xl text-spine-dark">
            Running — ready
          </p>
          <dl className="mt-6 border-t border-rule pt-4 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-soft">Local user</dt>
              <dd className="font-medium text-ink">{state.user.displayName}</dd>
            </div>
          </dl>
        </>
      )}

      {state.status === 'not-ready' && (
        <>
          <p role="status" className="mt-2 font-serif text-3xl text-alert">
            Not ready
          </p>
          <p className="mt-3 text-sm leading-6 text-ink">{state.reason}</p>
          <p className="mt-3 text-sm leading-6 text-ink-soft">
            Check that the app is fully running, then reload this page.
          </p>
        </>
      )}
    </aside>
  );
}
