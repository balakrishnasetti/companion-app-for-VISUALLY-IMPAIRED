const { body, param } = require('express-validator');
const MediaAsset = require('../models/MediaAsset');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const validate = require('../utils/validateRequest');
const { uploadImageFile, signedImageUrl, deleteImage } = require('../services/cloudinaryStorage');

const requireImageFile = (req, res, next) => {
  if (!req.file) return next(new ApiError(400, 'Please choose a JPEG, PNG, or WebP photo.'));
  return next();
};

const createValidation = [
  requireImageFile,
  body('name').optional().trim().isLength({ min: 1, max: 120 }),
  body('purpose').isIn(['SCENE', 'OBSTACLES', 'CURRENCY']),
  validate,
];

const create = asyncHandler(async (req, res) => {
  const uploaded = await uploadImageFile(req.file.path, `bala/user-media/${req.user.id}`);
  try {
    const media = await MediaAsset.create({
      user: req.user.id,
      name: req.body.name || 'Saved photo',
      purpose: req.body.purpose,
      publicId: uploaded.publicId,
      format: uploaded.format,
      bytes: uploaded.bytes,
    });
    res.status(201).json({ success: true, data: { media: presentMedia(media) } });
  } catch (error) {
    try {
      await deleteImage(uploaded.publicId);
    } catch (cleanupError) {
      console.error('Could not remove an unreferenced saved Cloudinary image:', cleanupError.message);
    }
    throw error;
  }
});

const list = asyncHandler(async (req, res) => {
  const media = await MediaAsset.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(100);
  res.json({ success: true, data: { media: media.map(presentMedia) } });
});

const remove = [
  param('id').isMongoId(),
  validate,
  asyncHandler(async (req, res) => {
    const media = await MediaAsset.findOne({ _id: req.params.id, user: req.user.id });
    if (!media) throw new ApiError(404, 'Saved photo not found.');
    await deleteImage(media.publicId);
    await media.deleteOne();
    res.json({ success: true, message: 'Saved photo deleted.' });
  }),
];

function presentMedia(media) {
  return {
    id: media.id,
    name: media.name,
    purpose: media.purpose,
    imageUrl: signedImageUrl(media.publicId, media.format),
    createdAt: media.createdAt,
  };
}

module.exports = { createValidation, create, list, remove };
