const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const express = require('express');

const originalUploadMaxMb = process.env.UPLOAD_MAX_MB;
process.env.UPLOAD_MAX_MB = '1';
const imageUpload = require('../src/middleware/imageUpload');
if (originalUploadMaxMb === undefined) delete process.env.UPLOAD_MAX_MB;
else process.env.UPLOAD_MAX_MB = originalUploadMaxMb;

const errorHandler = require('../src/middleware/errorHandler');
let server;
let baseUrl;
const uploadedPaths = [];

test.before(async () => {
  const app = express();
  app.use((req, res, next) => {
    req.user = { id: 'upload-test-user' };
    next();
  });
  app.post('/upload', imageUpload, (req, res) => {
    uploadedPaths.push(req.file.path);
    res.status(201).json({ fileExists: fs.existsSync(req.file.path) });
  });
  app.use(errorHandler);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('multipart image uploads stream to a temp file and clean it after the response', async () => {
  const form = new FormData();
  form.append('image', new Blob(['image'], { type: 'image/png' }), 'photo.png');
  const response = await fetch(`${baseUrl}/upload`, { method: 'POST', body: form });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { fileExists: true });

  const filePath = uploadedPaths[0];
  for (let attempt = 0; attempt < 20 && fs.existsSync(filePath); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(fs.existsSync(filePath), false);
});

test('multipart image uploads reject files above the configured size and unsupported types', async () => {
  const largeForm = new FormData();
  largeForm.append('image', new Blob([Buffer.alloc(1024 * 1024 + 1)], { type: 'image/png' }), 'large.png');
  const largeResponse = await fetch(`${baseUrl}/upload`, { method: 'POST', body: largeForm });
  assert.equal(largeResponse.status, 413);
  assert.equal((await largeResponse.json()).message, 'Photo uploads must be 1 MB or smaller.');

  const invalidForm = new FormData();
  invalidForm.append('image', new Blob(['gif'], { type: 'image/gif' }), 'photo.gif');
  const invalidResponse = await fetch(`${baseUrl}/upload`, { method: 'POST', body: invalidForm });
  assert.equal(invalidResponse.status, 400);
  assert.match((await invalidResponse.json()).message, /JPEG, PNG, or WebP/);
});
