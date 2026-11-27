const configuredOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const productionFrontendOrigin = 'https://companion-app-for-visually-impaired-n9tp.onrender.com';

module.exports = [...new Set([...configuredOrigins, productionFrontendOrigin])];
