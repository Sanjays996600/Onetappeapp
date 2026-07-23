// ============================================================================
// API client — the ONLY place the app talks HTTP.
// ----------------------------------------------------------------------------
// * Attaches the JWT from secure storage to every request.
// * Normalises the backend envelope { ok, data | error }.
// * On 401 (expired/invalid token) clears the session so the auth gate in
//   App.tsx sends the user back to the phone-login screen.
// ============================================================================
import AsyncStorage from '@react-native-async-storage/async-storage';

// Point this at your deployed API. For a local device test use your
// machine's LAN IP, e.g. http://192.168.1.10:4000
export const API_BASE_URL = 'http://10.0.2.2:4000';

const TOKEN_KEY = 'onetappe.jwt';

export async function saveToken(token: string) {
  await AsyncStorage.setItem(TOKEN_KEY, token);
}
export async function getToken() {
  return AsyncStorage.getItem(TOKEN_KEY);
}
export async function clearToken() {
  await AsyncStorage.removeItem(TOKEN_KEY);
}

export class ApiClientError extends Error {
  constructor(public code: string, message: string, public status: number) {
    super(message);
  }
}

let onUnauthorized: (() => void) | null = null;
/** App.tsx registers a callback that resets navigation to the login stack. */
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await getToken();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401) {
    await clearToken();
    onUnauthorized?.();
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    throw new ApiClientError(
      json?.error?.code ?? 'UNKNOWN',
      json?.error?.message ?? 'Something went wrong. Please try again.',
      res.status,
    );
  }
  return json.data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
};
