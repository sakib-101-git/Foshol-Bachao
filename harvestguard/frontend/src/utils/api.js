/**
 * API utilities: the one place the frontend talks to the backend.
 */

const TOKEN_KEY = 'harvestguard_token';
const USER_KEY = 'harvestguard_user';

/**
 * Backend address. Set VITE_API_BASE at build time (for example
 * https://your-backend.onrender.com/api). In development it defaults to
 * the local backend on port 3001.
 */
function getApiBase() {
  const fromEnv = import.meta.env.VITE_API_BASE;
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  if (import.meta.env.DEV) return 'http://localhost:3001/api';
  console.error('VITE_API_BASE is not set for this build, so API calls go to /api on this site.');
  return '/api';
}

export const API_BASE = getApiBase();

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function isLoggedIn() {
  return Boolean(getToken());
}

export function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

/** Headers for a request, with the login token when there is one. */
export function authHeaders(extra = {}) {
  const token = getToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
}

/** Called when the server says the login is missing or expired. */
export function handleUnauthorized() {
  clearSession();
  const path = window.location.pathname;
  if (!['/login', '/register', '/'].includes(path)) {
    window.location.assign(`/login?next=${encodeURIComponent(path)}`);
  }
}

/** Reads an error message from a failed response. */
export async function errorFromResponse(response, lang = 'en') {
  const data = await response.json().catch(() => null);
  if (!data) {
    return new Error(response.status === 404
      ? 'The server could not be reached. Check VITE_API_BASE.'
      : `Request failed (HTTP ${response.status})`);
  }
  const message = lang === 'bn' ? data.errorBn || data.error : data.error || data.errorBn;
  const err = new Error(message || `Request failed (HTTP ${response.status})`);
  err.status = response.status;
  return err;
}

/**
 * Makes an API request and returns the parsed JSON.
 * GET requests are retried on network errors, because a free host can take
 * a while to wake up. Other requests are never retried, so nothing is saved twice.
 */
async function apiRequest(endpoint, options = {}, retries = 2) {
  const method = (options.method || 'GET').toUpperCase();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers: authHeaders({ 'Content-Type': 'application/json', ...options.headers }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (response.status === 401 && !endpoint.startsWith('/auth/')) {
      handleUnauthorized();
    }
    if (!response.ok) throw await errorFromResponse(response);

    const type = response.headers.get('content-type') || '';
    if (!type.includes('application/json')) {
      throw new Error('The server sent an unexpected answer. Check VITE_API_BASE.');
    }
    return await response.json();
  } catch (err) {
    clearTimeout(timeoutId);
    const networkError = err.name === 'AbortError' || err instanceof TypeError;
    if (networkError && method === 'GET' && retries > 0) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return apiRequest(endpoint, options, retries - 1);
    }
    if (networkError) throw new Error('Could not connect to the server. Please try again.');
    throw err;
  }
}

// Auth APIs
export const auth = {
  login: (email, password) => 
    apiRequest('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    }),
    
  register: (userData) =>
    apiRequest('/auth/register', {
      method: 'POST',
      body: JSON.stringify(userData)
    }),
    
  getMe: () => apiRequest('/auth/me')
};

// Batch APIs
export const batches = {
  getAll: () => apiRequest('/batches'),
  
  getOne: (id) => apiRequest(`/batches/${id}`),
  
  create: (batchData) =>
    apiRequest('/batches', {
      method: 'POST',
      body: JSON.stringify(batchData)
    }),
    
  update: (id, updates) =>
    apiRequest(`/batches/${id}`, {
      method: 'PUT',
      body: JSON.stringify(updates)
    }),
    
  delete: (id) =>
    apiRequest(`/batches/${id}`, {
      method: 'DELETE'
    }),
    
  sync: (unsyncedBatches) =>
    apiRequest('/sync', {
      method: 'POST',
      body: JSON.stringify({ unsyncedBatches })
    }),
  
  recordLoss: (id, lossData) =>
    apiRequest(`/batches/${id}/record-loss`, {
      method: 'POST',
      body: JSON.stringify(lossData)
    }),
  
  getLossEvents: (id) =>
    apiRequest(`/batches/${id}/loss-events`),
  
  getLossStats: () =>
    apiRequest('/batches/stats/loss')
};

// Weather API
export const weather = {
  get: (upazila, lang = 'bn') =>
    apiRequest(`/weather?upazila=${encodeURIComponent(upazila)}&lang=${lang}`),
    
  getLocations: () => apiRequest('/weather/locations')
};

// AI APIs
export const ai = {
  scanCrop: (image, cropType) =>
    apiRequest('/scanner/analyze', { method: 'POST', body: JSON.stringify({ image, cropType }) }),
  identifyPest: (imageBase64, cropType, location) =>
    apiRequest('/pest/identify', { method: 'POST', body: JSON.stringify({ imageBase64, cropType, location }) }),
};

// Community risk map (public)
export const community = {
  activeFarmers: () => apiRequest('/users/active'),
};

// Export APIs
export const exportApi = {
  getJSON: () => apiRequest('/export/json'),
  getBadges: () => apiRequest('/export/badges')
};

// Check if online
export function isOnline() {
  return navigator.onLine;
}

