// While developing, the website (port 5173) and the server (port 4000) are separate.
// In the built version the server also serves the website, so requests stay on one address.
const fromEnv = import.meta.env.VITE_API_URL;
export const API_URL =
  fromEnv !== undefined ? fromEnv : import.meta.env.PROD ? '' : 'http://localhost:4000';

// Every request includes the login cookie. Errors carry the server's message and code.
export async function api(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code;
    try {
      const data = await res.json();
      if (data.error) message = data.error;
      code = data.code;
    } catch {
      /* response had no JSON body */
    }
    const err = new Error(message);
    err.status = res.status;
    err.code = code;
    throw err;
  }
  return res.json();
}

export const loginUrl = `${API_URL}/auth/github`;
// Asks GitHub for the wider "repo" permission (needed for private repositories), then returns to `next`.
export const privateLoginUrl = (next) =>
  `${API_URL}/auth/github?private=1&next=${encodeURIComponent(next || '/')}`;

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function timeAgo(iso) {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}
