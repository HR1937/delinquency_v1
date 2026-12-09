export const API_BASE = (
  import.meta.env?.VITE_API_BASE_URL || (import.meta.env?.PROD ? 'https://delinquency-backend.onrender.com' : '')
).replace(/\/$/, '');

export function apiHeaders(): Record<string, string> {
  return {};
}
