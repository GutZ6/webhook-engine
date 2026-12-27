'use client';

import { useCallback, useEffect, useState } from 'react';

interface DashboardItem {
  id?: string;
  url?: string;
  status?: string;
  event?: string;
  statusCode?: number | null;
  attemptCount?: number;
  createdAt?: string;
  responseBody?: string | null;
  payload?: unknown;
  endpoint?: {
    url?: string;
  };
  [key: string]: unknown;
}

// The API response shape is intentionally traversed dynamically by path.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getItems(data: any, path: string[]): DashboardItem[] {
  if (Array.isArray(data)) {
    return data;
  }

  if (data === null || typeof data !== 'object') {
    return [];
  }

  let value = data;
  for (const key of path) {
    if (value === null || typeof value !== 'object' || !(key in value)) {
      return [];
    }
    value = value[key];
  }

  return Array.isArray(value) ? value : [];
}

function getActiveJobCount(data: unknown): number {
  if (
    data &&
    typeof data === 'object' &&
    'activeJobCount' in data &&
    typeof data.activeJobCount === 'number'
  ) {
    return data.activeJobCount;
  }

  return 0;
}

function formatRelativeTime(value?: string): string {
  if (!value) return '—';

  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) return value;

  const seconds = Math.round((Date.now() - timestamp) / 1000);
  const direction = seconds < 0 ? 'in ' : '';
  const elapsed = Math.abs(seconds);
  if (elapsed < 60) return `${direction}${elapsed}s${direction ? '' : ' ago'}`;
  if (elapsed < 3600) {
    const minutes = Math.floor(elapsed / 60);
    return `${direction}${minutes}m${direction ? '' : ' ago'}`;
  }
  if (elapsed < 86400) {
    const hours = Math.floor(elapsed / 3600);
    return `${direction}${hours}h${direction ? '' : ' ago'}`;
  }
  const days = Math.floor(elapsed / 86400);
  return `${direction}${days}d${direction ? '' : ' ago'}`;
}

function getStatusClasses(status?: string): string {
  switch (status?.toUpperCase()) {
    case 'DELIVERED':
    case 'SUCCEEDED':
    case 'SUCCESS':
      return 'bg-green-100 text-green-800';
    case 'PENDING':
    case 'RETRY_SCHEDULED':
    case 'PROCESSING':
      return 'bg-amber-100 text-amber-800';
    case 'FAILED':
      return 'bg-red-100 text-red-800';
    default:
      return 'bg-muted text-muted-foreground';
  }
}

export default function Page() {
  const [endpoints, setEndpoints] = useState<DashboardItem[]>([]);
  const [deliveries, setDeliveries] = useState<DashboardItem[]>([]);
  const [activeJobCount, setActiveJobCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newSecret, setNewSecret] = useState('');
  const [savingEndpoint, setSavingEndpoint] = useState(false);
  const [selectedDelivery, setSelectedDelivery] = useState<DashboardItem | null>(null);

  const loadDashboard = useCallback(async (signal?: AbortSignal, initial = false) => {
    if (initial) setLoading(true);
    else setRefreshing(true);
    setError('');

    try {
      const [endpointsResponse, deliveriesResponse] = await Promise.all([
        fetch('/api/endpoints', { signal, cache: 'no-store' }),
        fetch('/api/deliveries?limit=20', { signal, cache: 'no-store' }),
      ]);

      if (!endpointsResponse.ok || !deliveriesResponse.ok) {
        throw new Error('Failed to load dashboard data.');
      }

      const [endpointsData, deliveriesData] = await Promise.all([
        endpointsResponse.json(),
        deliveriesResponse.json(),
      ]);

      setEndpoints(getItems(endpointsData, ['data']));
      setDeliveries(getItems(deliveriesData, ['data']));
      setActiveJobCount(getActiveJobCount(deliveriesData));
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') {
        return;
      }
      setError(cause instanceof Error ? cause.message : 'Failed to load dashboard data.');
    } finally {
      if (initial) setLoading(false);
      else setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadDashboard(controller.signal, true));
    return () => controller.abort();
  }, [loadDashboard]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!selectedDelivery) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedDelivery(null);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selectedDelivery]);

  useEffect(() => {
    if (activeJobCount === 0) return;

    const controller = new AbortController();
    let timeout: number;
    const refreshAfterInterval = () => {
      timeout = window.setTimeout(async () => {
        await loadDashboard(controller.signal);
        if (!controller.signal.aborted) refreshAfterInterval();
      }, 3000);
    };

    refreshAfterInterval();
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [activeJobCount, loadDashboard]);

  const sendTestWebhook = async () => {
    setSending(true);
    setError('');
    setNotice('');

    try {
      const response = await fetch('/api/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'webhook.test',
          data: {
            message: 'Test webhook from dashboard',
            sentAt: new Date().toISOString(),
          },
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to send test webhook.');
      }

      const result: unknown = await response.json();
      if (
        !result ||
        typeof result !== 'object' ||
        !('queued' in result) ||
        typeof result.queued !== 'number'
      ) {
        throw new Error('The dispatch response did not include a queued job count.');
      }

      setNotice(`Queued ${result.queued} delivery job${result.queued === 1 ? '' : 's'}.`);
      await loadDashboard();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to send test webhook.');
    } finally {
      setSending(false);
    }
  };

  const handleAddEndpoint = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingEndpoint(true);
    setError('');
    setNotice('');

    try {
      const response = await fetch('/api/endpoints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: newUrl.trim(),
          secret: newSecret.trim() || undefined,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to register endpoint.');
      }

      setNewUrl('');
      setNewSecret('');
      setNotice('Endpoint registered.');
      await loadDashboard();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to register endpoint.');
    } finally {
      setSavingEndpoint(false);
    }
  };

  const handleDeleteEndpoint = async (id: string) => {
    if (!window.confirm('Delete this endpoint?')) {
      return;
    }

    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/endpoints?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Failed to delete endpoint.');
      }

      setNotice('Endpoint deleted.');
      await loadDashboard();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to delete endpoint.');
    }
  };

  const selectedPayload = selectedDelivery?.payload;
  const formattedPayload = JSON.stringify(selectedPayload, null, 2) ?? String(selectedPayload ?? '—');

  return (
    <main className="mx-auto min-h-screen max-w-6xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Webhook dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">Monitor endpoints and delivery activity.</p>
        </div>
        <button
          type="button"
          onClick={sendTestWebhook}
          disabled={sending}
          className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          {sending ? 'Sending...' : '⚡ Send Test Webhook'}
        </button>
      </header>

      {notice && (
        <p role="status" className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}

      <section className="space-y-4 rounded-lg border bg-card p-5 text-card-foreground">
        <div>
          <h2 className="text-lg font-semibold">Register New Endpoint</h2>
          <p className="text-sm text-muted-foreground">Add a destination to receive webhook events.</p>
        </div>
        <form onSubmit={handleAddEndpoint} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <label className="grid gap-1.5 text-sm font-medium">
            URL
            <input
              type="url"
              required
              value={newUrl}
              onChange={(event) => setNewUrl(event.target.value)}
              placeholder="https://example.com/webhook"
              className="rounded-md border bg-background px-3 py-2 font-normal"
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Signing Secret <span className="font-normal text-muted-foreground">(optional)</span>
            <input
              type="password"
              value={newSecret}
              onChange={(event) => setNewSecret(event.target.value)}
              placeholder="Generate automatically"
              className="rounded-md border bg-background px-3 py-2 font-normal"
            />
          </label>
          <button
            type="submit"
            disabled={savingEndpoint}
            className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
          >
            {savingEndpoint ? 'Registering...' : 'Register Endpoint'}
          </button>
        </form>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Endpoints</h2>
        {loading ? (
          <p className="text-muted-foreground">Loading endpoints...</p>
        ) : endpoints.length === 0 ? (
          <p className="rounded-lg border p-6 text-muted-foreground">No endpoints registered.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">URL</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {endpoints.map((endpoint) => (
                  <tr key={endpoint.id} className="border-t">
                    <td className="break-all px-4 py-3">{endpoint.url ?? ''}</td>
                    <td className="px-4 py-3">{endpoint.status ?? 'ACTIVE'}</td>
                    <td className="px-4 py-3 font-mono text-xs">{endpoint.id}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleDeleteEndpoint(String(endpoint.id ?? ''))}
                        className="rounded-md bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Recent deliveries</h2>
            <p className="text-sm text-muted-foreground">Select a row to inspect the delivery payload and response.</p>
          </div>
          <div className="flex items-center gap-3">
            {activeJobCount > 0 && (
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <span className="h-2 w-2 animate-pulse rounded-full bg-green-500" aria-hidden="true" />
                Live
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadDashboard()}
              disabled={refreshing}
              className="rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:cursor-wait disabled:opacity-60"
            >
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>
        {loading ? (
          <p className="text-muted-foreground">Loading deliveries...</p>
        ) : deliveries.length === 0 ? (
          <p className="rounded-lg border p-6 text-muted-foreground">No recent deliveries.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full min-w-[900px] table-fixed text-left text-sm">
              <thead className="bg-muted">
                <tr>
                  <th className="w-[28%] px-4 py-3 font-medium">Target URL</th>
                  <th className="w-[18%] px-4 py-3 font-medium">Event</th>
                  <th className="w-[15%] px-4 py-3 font-medium">Status</th>
                  <th className="w-[12%] px-4 py-3 font-medium">HTTP status</th>
                  <th className="w-[10%] px-4 py-3 font-medium">Attempt #</th>
                  <th className="w-[17%] px-4 py-3 font-medium">Created at</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((delivery) => {
                  const targetUrl = delivery.endpoint?.url ?? '—';
                  const status = delivery.status ?? 'UNKNOWN';

                  return (
                    <tr
                      key={delivery.id}
                      tabIndex={0}
                      role="button"
                      aria-label={`View ${delivery.event ?? 'delivery'} details`}
                      onClick={() => setSelectedDelivery(delivery)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setSelectedDelivery(delivery);
                        }
                      }}
                      className="cursor-pointer border-t transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <td className="max-w-0 px-4 py-3">
                        <span className="block truncate" title={targetUrl}>{targetUrl}</span>
                      </td>
                      <td className="truncate px-4 py-3" title={delivery.event ?? ''}>{delivery.event ?? '—'}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${getStatusClasses(status)}`}>
                          {status}
                        </span>
                      </td>
                      <td className="px-4 py-3">{delivery.statusCode ?? '—'}</td>
                      <td className="px-4 py-3">{delivery.attemptCount ?? '—'}</td>
                      <td className="px-4 py-3" title={delivery.createdAt ? new Date(delivery.createdAt).toLocaleString() : ''}>
                        <time dateTime={delivery.createdAt}>{formatRelativeTime(delivery.createdAt)}</time>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedDelivery && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40"
          onClick={() => setSelectedDelivery(null)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="delivery-detail-title"
            onClick={(event) => event.stopPropagation()}
            className="h-full w-full max-w-xl overflow-y-auto border-l bg-background p-6 shadow-xl"
          >
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <h2 id="delivery-detail-title" className="text-xl font-semibold">Delivery details</h2>
                <p className="mt-1 text-sm text-muted-foreground">{selectedDelivery.event ?? 'Webhook delivery'}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDelivery(null)}
                className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
              >
                Close
              </button>
            </div>

            <dl className="grid gap-4 text-sm">
              <div>
                <dt className="font-medium text-muted-foreground">Target URL</dt>
                <dd className="mt-1 break-all font-mono text-xs">{selectedDelivery.endpoint?.url ?? '—'}</dd>
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Job ID / delivery record</dt>
                <dd className="mt-1 break-all font-mono text-xs">{selectedDelivery.id ?? '—'}</dd>
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Event name</dt>
                <dd className="mt-1">{selectedDelivery.event ?? '—'}</dd>
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Idempotency key</dt>
                <dd className="mt-1 text-muted-foreground">Not stored for this delivery.</dd>
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Attempts / error message</dt>
                <dd className="mt-1">
                  {selectedDelivery.attemptCount ?? '—'} attempt{selectedDelivery.attemptCount === 1 ? '' : 's'}
                </dd>
                {selectedDelivery.responseBody && (
                  <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-mono text-xs">
                    {selectedDelivery.responseBody}
                  </pre>
                )}
              </div>
              <div>
                <dt className="font-medium text-muted-foreground">Payload</dt>
                <dd className="mt-2">
                  <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-mono text-xs">
                    {formattedPayload}
                  </pre>
                </dd>
              </div>
            </dl>
          </aside>
        </div>
      )}
    </main>
  );
}
