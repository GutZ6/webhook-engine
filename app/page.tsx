'use client';

import { useCallback, useEffect, useState } from 'react';

interface DashboardItem {
  id?: string;
  url?: string;
  status?: string;
  event?: string;
  statusCode?: number | null;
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

export default function Page() {
  const [endpoints, setEndpoints] = useState<DashboardItem[]>([]);
  const [deliveries, setDeliveries] = useState<DashboardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newSecret, setNewSecret] = useState('');
  const [savingEndpoint, setSavingEndpoint] = useState(false);

  const loadDashboard = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');

    try {
      const [endpointsResponse, deliveriesResponse] = await Promise.all([
        fetch('/api/endpoints', { signal }),
        fetch('/api/deliveries?limit=20', { signal }),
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
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') {
        return;
      }
      setError(cause instanceof Error ? cause.message : 'Failed to load dashboard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadDashboard(controller.signal));
    return () => controller.abort();
  }, [loadDashboard]);

  const sendTestWebhook = async () => {
    setSending(true);
    setError('');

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
    try {
      const response = await fetch(`/api/endpoints?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Failed to delete endpoint.');
      }

      await loadDashboard();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to delete endpoint.');
    }
  };

  return (
    <main className="mx-auto min-h-screen max-w-5xl space-y-8 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Webhook dashboard</h1>
        <button
          type="button"
          onClick={sendTestWebhook}
          disabled={sending}
          className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          {sending ? 'Sending...' : '⚡ Send Test Webhook'}
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}

      <section className="space-y-4 rounded-lg border bg-card p-6 text-card-foreground">
        <h2 className="text-xl font-semibold">Register New Endpoint</h2>
        <form onSubmit={handleAddEndpoint} className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium">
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
          <label className="grid gap-2 text-sm font-medium">
            Signing Secret (optional)
            <input
              type="password"
              value={newSecret}
              onChange={(event) => setNewSecret(event.target.value)}
              placeholder="Leave blank to generate one"
              className="rounded-md border bg-background px-3 py-2 font-normal"
            />
          </label>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={savingEndpoint}
              className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {savingEndpoint ? 'Registering...' : 'Register Endpoint'}
            </button>
          </div>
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
        <h2 className="text-xl font-semibold">Recent deliveries</h2>
        {loading ? (
          <p className="text-muted-foreground">Loading deliveries...</p>
        ) : deliveries.length === 0 ? (
          <p className="rounded-lg border p-6 text-muted-foreground">No recent deliveries.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted">
                <tr>
                  <th className="px-4 py-3 font-medium">Event</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">HTTP status</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((delivery) => {
                  const succeeded = String(delivery.status).toUpperCase() === 'SUCCESS';
                  return (
                    <tr key={delivery.id} className="border-t">
                      <td className="px-4 py-3">{delivery.event ?? ''}</td>
                      <td
                        className={`px-4 py-3 font-medium ${succeeded ? 'text-green-600' : 'text-red-600'}`}
                      >
                        {succeeded ? 'SUCCESS' : 'FAILED'}
                      </td>
                      <td className="px-4 py-3">{delivery.statusCode ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
