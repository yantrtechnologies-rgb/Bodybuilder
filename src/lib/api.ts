// Every backend call goes through here. The session token is sent as a Bearer header
// (no cookies), so the same code works unchanged inside a packaged mobile app.
const BASE = (import.meta.env.VITE_API_URL as string | undefined) || '/api';
const KEY = 'bodybuilder.token';

let token: string | null = localStorage.getItem(KEY);

export function setToken(next: string | null) {
  token = next;
  if (next) localStorage.setItem(KEY, next);
  else localStorage.removeItem(KEY);
}
export const hasToken = () => Boolean(token);

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && token && !path.startsWith('/auth/login')) {
    setToken(null);
    window.dispatchEvent(new Event('bodybuilder:signed-out'));
  }
  // Extra fields the server sends with an error (e.g. mfaRequired) travel on the Error object.
  if (!res.ok) throw Object.assign(new Error(data?.error || 'Something went wrong. Please try again.'), data && typeof data === 'object' ? { ...data, error: undefined } : {});
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body ?? {}),
  del: <T>(path: string, body?: unknown) => request<T>('DELETE', path, body),
};
