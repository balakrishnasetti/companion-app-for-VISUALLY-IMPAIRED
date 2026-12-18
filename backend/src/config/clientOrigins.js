const configuredOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const productionFrontendOrigin = 'https://companion-app-for-visually-impaired-n9tp.onrender.com';

const allowedOrigins = [...new Set([...configuredOrigins, productionFrontendOrigin])];

// In development the frontend is often opened as http://127.0.0.1:5173 or from a phone
// at http://192.168.x.x:5173 (Vite runs with --host 0.0.0.0). The browser then reports a
// CORS failure as a network error, which the app shows as "Cannot reach the BALA server".
const DEV_ORIGIN = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(?::\d+)?$/i;

function isAllowedOrigin(origin) {
  if (!origin) return true; // same-origin requests, curl, health checks
  if (allowedOrigins.includes(origin)) return true;
  return process.env.NODE_ENV !== 'production' && DEV_ORIGIN.test(origin);
}

// Function form accepted by both `cors` and socket.io.
function originCheck(origin, callback) {
  callback(null, isAllowedOrigin(origin));
}

module.exports = allowedOrigins;
module.exports.isAllowedOrigin = isAllowedOrigin;
module.exports.originCheck = originCheck;
