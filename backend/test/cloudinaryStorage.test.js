const assert = require('node:assert/strict');
const test = require('node:test');
const cloudinary = require('cloudinary').v2;
const {
  uploadImage,
  signedImageUrl,
  deleteImage,
  validateImage,
  MAX_IMAGE_BYTES,
} = require('../src/services/cloudinaryStorage');
const ApiError = require('../src/utils/ApiError');

const originalEnvironment = {
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
};
const originalUpload = cloudinary.uploader.upload;
const originalDestroy = cloudinary.uploader.destroy;

test.after(() => {
  for (const [key, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  cloudinary.uploader.upload = originalUpload;
  cloudinary.uploader.destroy = originalDestroy;
});

test('hazard-photo validation accepts supported image data and rejects other input', () => {
  assert.doesNotThrow(() => validateImage('data:image/png;base64,eA=='));
  assert.throws(() => validateImage('https://example.com/photo.png'), ApiError);
  assert.throws(() => validateImage('data:image/svg+xml;base64,PHN2Zz4='), ApiError);
  assert.throws(
    () => validateImage(`data:image/png;base64,${Buffer.alloc(MAX_IMAGE_BYTES + 1).toString('base64')}`),
    (error) => error instanceof ApiError && error.statusCode === 413,
  );
});

test('image upload requires backend Cloudinary credentials', async () => {
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  await assert.rejects(
    uploadImage('data:image/png;base64,eA==', 'bala/test'),
    (error) => error instanceof ApiError && error.statusCode === 503,
  );
});

test('image uploads use authenticated Cloudinary assets and return metadata only', async () => {
  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = 'test-key';
  process.env.CLOUDINARY_API_SECRET = 'test-secret';
  let uploaded;
  cloudinary.uploader.upload = async (data, options) => {
    uploaded = { data, options };
    return {
      secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/test.jpg',
      public_id: 'bala/test/test',
      format: 'png',
      bytes: 42,
      width: 2,
      height: 3,
    };
  };
  const result = await uploadImage('data:image/png;base64,eA==', 'bala/test');
  assert.deepEqual(uploaded, {
    data: 'data:image/png;base64,eA==',
    options: {
      folder: 'bala/test',
      resource_type: 'image',
      type: 'authenticated',
      allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    },
  });
  assert.deepEqual(result, {
    publicId: 'bala/test/test',
    format: 'png',
    bytes: 42,
    width: 2,
    height: 3,
  });
});

test('signed image URLs use authenticated Cloudinary delivery', () => {
  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = 'test-key';
  process.env.CLOUDINARY_API_SECRET = 'test-secret';
  const url = new URL(signedImageUrl('bala/test/test', 'png'));
  assert.match(url.pathname, /\/image\/authenticated\/s--[^/]+--\/v1\/bala\/test\/test\.png$/);
});

test('deleting a saved image removes the authenticated Cloudinary asset', async () => {
  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = 'test-key';
  process.env.CLOUDINARY_API_SECRET = 'test-secret';
  let destroyed;
  cloudinary.uploader.destroy = async (publicId, options) => {
    destroyed = { publicId, options };
    return { result: 'ok' };
  };
  await deleteImage('bala/test/test');
  assert.deepEqual(destroyed, {
    publicId: 'bala/test/test',
    options: { invalidate: true, resource_type: 'image', type: 'authenticated' },
  });
});
