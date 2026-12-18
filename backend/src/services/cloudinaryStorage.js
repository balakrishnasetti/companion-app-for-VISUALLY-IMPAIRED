const cloudinary = require('cloudinary').v2;
const fs = require('node:fs/promises');
const ApiError = require('../utils/ApiError');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const DEFAULT_CLOUDINARY_UPLOAD_MAX_MB = 300;
const IMAGE_DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const IMAGE_UPLOAD_OPTIONS = {
  resource_type: 'image',
  type: 'authenticated',
  allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
};

function configureCloudinary() {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    throw new ApiError(503, 'Cloudinary image storage is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET on the backend.');
  }
  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
    secure: true,
  });
  return cloudinary;
}

function validateImage(imageData) {
  if (typeof imageData !== 'string') throw new ApiError(400, 'Please choose a JPEG, PNG, or WebP hazard photo.');
  const match = IMAGE_DATA_URL.exec(imageData);
  if (!match) throw new ApiError(400, 'Please choose a JPEG, PNG, or WebP hazard photo.');
  const imageBytes = Buffer.from(match[2], 'base64');
  if (imageBytes.length > MAX_IMAGE_BYTES) throw new ApiError(413, 'Hazard photos must be 5 MB or smaller.');
}

async function uploadImage(imageData, folder) {
  validateImage(imageData);
  try {
    const result = await configureCloudinary().uploader.upload(imageData, {
      folder,
      ...IMAGE_UPLOAD_OPTIONS,
    });
    return imageMetadata(result);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error('Cloudinary image upload failed:', error.message);
    throw new ApiError(502, 'The image could not be uploaded to Cloudinary. Please try again or continue without it.');
  }
}

async function uploadImageFile(filePath, folder) {
  if (typeof filePath !== 'string' || !filePath) throw new ApiError(400, 'Please choose a JPEG, PNG, or WebP photo.');
  const maxUploadMb = Number(process.env.CLOUDINARY_UPLOAD_MAX_MB || DEFAULT_CLOUDINARY_UPLOAD_MAX_MB);
  if (!Number.isSafeInteger(maxUploadMb) || maxUploadMb <= 0) {
    throw new Error('CLOUDINARY_UPLOAD_MAX_MB must be a positive whole number.');
  }
  const file = await fs.stat(filePath);
  if (!file.isFile()) throw new ApiError(400, 'Please choose a valid image file.');
  if (file.size > maxUploadMb * 1024 * 1024) {
    throw new ApiError(413, `Cloudinary uploads must be ${maxUploadMb} MB or smaller.`);
  }
  try {
    const service = configureCloudinary();
    const result = await new Promise((resolve, reject) => {
      service.uploader.upload_large(filePath, {
        folder,
        ...IMAGE_UPLOAD_OPTIONS,
        chunk_size: 20 * 1024 * 1024,
      }, (error, response) => (error ? reject(error) : resolve(response)));
    });
    return imageMetadata(result);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error('Cloudinary chunked image upload failed:', error.message);
    throw new ApiError(502, 'The image could not be uploaded to Cloudinary. Please try again or continue without it.');
  }
}

function imageMetadata(result) {
  return {
    publicId: result.public_id,
    format: result.format,
    bytes: result.bytes,
    width: result.width,
    height: result.height,
  };
}

function signedImageUrl(publicId, format) {
  const service = configureCloudinary();
  return service.url(publicId, {
    secure: true,
    resource_type: 'image',
    type: 'authenticated',
    format,
    sign_url: true,
  });
}

async function deleteImage(publicId) {
  if (!publicId) return;
  try {
    const result = await configureCloudinary().uploader.destroy(publicId, {
      invalidate: true,
      resource_type: 'image',
      type: 'authenticated',
    });
    if (result.result !== 'ok' && result.result !== 'not found') {
      throw new Error(`Unexpected Cloudinary deletion result: ${result.result}`);
    }
  } catch (error) {
    console.error('Cloudinary image deletion failed:', error.message);
    throw error;
  }
}

module.exports = {
  uploadImage,
  uploadImageFile,
  signedImageUrl,
  deleteImage,
  validateImage,
  MAX_IMAGE_BYTES,
};
