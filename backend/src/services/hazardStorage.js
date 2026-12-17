const Hazard = require('../models/Hazard');
const { uploadImage, deleteImage } = require('./cloudinaryStorage');

async function createHazard(data) {
  const image = data.image ? await uploadImage(data.image, 'bala/hazard-reports') : null;
  try {
    return await Hazard.create({
      reporter: data.reporter,
      category: data.category,
      description: data.description,
      location: data.location,
      ...(data.offlineRequestId ? { offlineRequestId: data.offlineRequestId } : {}),
      ...(image ? { imagePublicId: image.publicId, imageFormat: image.format } : {}),
    });
  } catch (error) {
    if (image) {
      try {
        await deleteImage(image.publicId);
      } catch (cleanupError) {
        console.error('Could not remove the unreferenced Cloudinary hazard photo:', cleanupError.message);
      }
    }
    throw error;
  }
}

module.exports = { createHazard };
