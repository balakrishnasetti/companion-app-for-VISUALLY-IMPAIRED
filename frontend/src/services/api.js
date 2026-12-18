import axios from 'axios';

const configuredApiUrl = import.meta.env.VITE_API_URL || (
  import.meta.env.PROD
    ? 'https://companion-app-for-visually-impaired.onrender.com/api'
    : `http://${typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : 'localhost'}:5000/api`
);
const normalizedApiUrl = configuredApiUrl.replace(/\/+$/, '');
const apiBaseUrl = normalizedApiUrl.endsWith('/api')
  ? normalizedApiUrl
  : `${normalizedApiUrl}/api`;

const api = axios.create({
  baseURL: apiBaseUrl,
  withCredentials: true,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

export function apiMessage(error) {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === 'ECONNABORTED') return 'The request took too long. Please try again.';
  if (!error?.response) {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 'You appear to be offline. Check your connection and try again.';
    }
    return 'Cannot reach the BALA server. Make sure the backend is running and try again.';
  }
  return 'Something went wrong. Please try again.';
}

export default api;
