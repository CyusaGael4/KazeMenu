import axios from 'axios';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const REQUEST_TIMEOUT = parseInt(import.meta.env.VITE_REQUEST_TIMEOUT || '30000', 10);
const MAX_RETRIES = 2;
const CSRF_HEADER = 'x-csrf-token';
const CSRF_URL = '/api/auth/csrf';

// The CSRF token lives in memory. The browser holds a signed copy in a cookie
// that this origin cannot read, so the server also returns it in JSON.
let csrfToken = null;
let csrfRequest = null;

const setHeader = (config, name, value) => {
  if (typeof config.headers?.set === 'function') config.headers.set(name, value);
  else config.headers = { ...config.headers, [name]: value };
};

export const fetchCsrfToken = () => {
  if (!csrfRequest) {
    csrfRequest = api
      .get(CSRF_URL)
      .then(({ data }) => {
        csrfToken = data?.data?.csrfToken || null;
        return csrfToken;
      })
      .finally(() => {
        csrfRequest = null;
      });
  }
  return csrfRequest;
};

const ensureCsrfToken = async () => csrfToken || fetchCsrfToken();

// Sign-in and sign-out rotate the token on the server and return the new one.
const adoptCsrfToken = (response) => {
  const next = response?.data?.data?.csrfToken;
  if (typeof next === 'string' && next.length > 0) csrfToken = next;
  return response;
};

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  timeout: REQUEST_TIMEOUT,
});

// Request interceptor - attach the CSRF token for state-changing calls and add
// cache-busting for non-GET requests
api.interceptors.request.use(
  async (config) => {
    const method = (config.method || 'get').toLowerCase();
    if (method !== 'get') {
      config.params = { ...config.params, _t: Date.now() };
      if (config.url !== CSRF_URL) {
        try {
          const token = await ensureCsrfToken();
          if (token) setHeader(config, CSRF_HEADER, token);
        } catch {
          // The server rejects the request if a token is required.
        }
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor - handle errors and retry logic
api.interceptors.response.use(
  (response) => adoptCsrfToken(response),
  async (error) => {
    const config = error.config;

    // A stale CSRF token is recovered once with a fresh token.
    if (
      error.response?.status === 403 &&
      error.response.data?.code === 'CSRF' &&
      config &&
      !config._csrfRetried
    ) {
      config._csrfRetried = true;
      csrfToken = null;
      try {
        const token = await fetchCsrfToken();
        if (token) {
          setHeader(config, CSRF_HEADER, token);
          return api(config);
        }
      } catch {
        // Fall through to the normal error handling below.
      }
    }

    // Handle timeout errors
    if (error.code === 'ECONNABORTED' || error.message.includes('timeout')) {
      return Promise.reject({
        success: false,
        message: 'Request timed out. Please try again.',
        status: 504,
        isTimeout: true,
      });
    }

    // Handle network errors
    if (!error.response) {
      return Promise.reject({
        success: false,
        message: 'Network error. Please check your connection.',
        status: 0,
        isNetworkError: true,
      });
    }

    // Handle server errors with retry
    if (error.response.status >= 500 && config._retryCount < MAX_RETRIES) {
      config._retryCount = (config._retryCount || 0) + 1;
      return api(config);
    }

    // Return structured error response
    return Promise.reject({
      success: false,
      message: error.response.data?.message || 'An error occurred',
      status: error.response.status,
      details: error.response.data?.details,
      isTimeout: false,
      isNetworkError: false,
    });
  }
);

export default api;
export { API_BASE };
