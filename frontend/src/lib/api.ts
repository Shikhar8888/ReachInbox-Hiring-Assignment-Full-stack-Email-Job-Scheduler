import { EmailJob, Counts } from './types';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      ...(!isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({} as { error?: string }));
    throw new Error(errBody.error || `Request failed with status ${res.status}`);
  }
  return res.json();
}

export const api = {
  me: () => request<{ id: string; name: string; email: string; avatarUrl?: string }>('/api/auth/me'),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  googleLoginUrl: () => `${API_BASE}/api/auth/google`,

  senders: () => request<{ id: string; label: string }[]>('/api/emails/senders'),
  createSender: (label: string) =>
    request<{ id: string; label: string }>('/api/emails/senders', { method: 'POST', body: JSON.stringify({ label }) }),
  parseLeads: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ count: number; emails: string[] }>('/api/emails/parse-leads', {
      method: 'POST',
      body: form,
    });
  },
  schedule: (payload: Record<string, unknown>) =>
    request('/api/emails/schedule', { method: 'POST', body: JSON.stringify(payload) }),
  counts: () => request<Counts>('/api/emails/counts'),
  scheduled: () => request<EmailJob[]>('/api/emails/scheduled'),
  sent: () => request<EmailJob[]>('/api/emails/sent'),
  search: (q: string) => request<EmailJob[]>(`/api/emails/search?q=${encodeURIComponent(q)}`),
  cancel: (id: string) => request(`/api/emails/${id}`, { method: 'DELETE' }),

  slackStatus: () => request<{ connected: boolean; teamName: string | null }>('/api/slack/status'),
  slackConnectUrl: () => `${API_BASE}/api/slack/connect`,
};
