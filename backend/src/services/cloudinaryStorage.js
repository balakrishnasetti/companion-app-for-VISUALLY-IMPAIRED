const cloudinary = require('cloudinary').v2;
const ApiError = require('../utils/ApiError');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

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
      resource_type: 'image',
      type: 'authenticated',
      allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
    });
    return {
      publicId: result.public_id,
      format: result.format,
      bytes: result.bytes,
      width: result.width,
      height: result.height,
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    console.error('Cloudinary image upload failed:', error.message);
    throw new ApiError(502, 'The image could not be uploaded to Cloudinary. Please try again or continue without it.');
  }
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
  signedImageUrl,
  deleteImage,
  validateImage,
  MAX_IMAGE_BYTES,
};
