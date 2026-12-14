const API_BASE = (
  import.meta.env.VITE_API_URL ??
  (import.meta.env.DEV ? 'http://localhost:4000' : '')
).replace(/\/+$/, '');

const TOKEN_KEY = 'turfup_token';

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage issues.
  }
}

export class ApiError extends Error {
  constructor({ status, code, message, details }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const listeners = new Set();

export function onUnauthorized(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function notifyUnauthorized() {
  listeners.forEach((fn) => fn());
}

export async function apiRequest(
  path,
  { method = 'GET', body, token, signal, retryNetwork = false } = {},
) {
  const activeToken = token !== undefined ? token : getToken();
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }

  const execute = async () => {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });

    const data = await res.json().catch(() => null);

    if (!res.ok) {
      if (res.status === 401) {
        setToken(null);
        notifyUnauthorized();
      }
      const errObj = data?.error;
      throw new ApiError({
        status: res.status,
        code: errObj?.code || 'REQUEST_FAILED',
        message: errObj?.message || `Request failed (${res.status})`,
        details: errObj?.details,
      });
    }

    return data;
  };

  if (!retryNetwork) {
    return execute();
  }

  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await execute();
    } catch (err) {
      if (err instanceof ApiError || err?.name === 'AbortError') {
        throw err;
      }
      lastError = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export async function pingHealth({ signal } = {}) {
  return apiRequest('/health', { signal, retryNetwork: true, token: null });
}
