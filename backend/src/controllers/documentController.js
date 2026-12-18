const { body, param } = require('express-validator');
const Document = require('../models/Document');
const OCRResult = require('../models/OCRResult');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const validate = require('../utils/validateRequest');
const { SUPPORTED_LANGUAGES } = require('../constants/languages');
const { uploadImageFile, signedImageUrl, deleteImage } = require('../services/cloudinaryStorage');

const requireImageFile = (req, res, next) => {
  if (!req.file) return next(new ApiError(400, 'Please choose a JPEG, PNG, or WebP photo.'));
  return next();
};

const createValidation = [
  requireImageFile,
  body('name').trim().isLength({ min: 1, max: 120 }),
  body('text').isString().isLength({ min: 1, max: 50000 }),
  body('language').optional().isIn(SUPPORTED_LANGUAGES),
  validate,
];

const create = asyncHandler(async (req, res) => {
  const image = await uploadImageFile(req.file.path, `bala/documents/${req.user.id}`);
  try {
    const document = await Document.create({
      user: req.user.id,
      name: req.body.name,
      extractedText: req.body.text,
      language: req.body.language || req.preference.language,
      imagePublicId: image.publicId,
      imageFormat: image.format,
    });
    await OCRResult.create({ user: req.user.id, document: document.id, language: document.language, textLength: document.extractedText.length });
    res.status(201).json({ success: true, data: { document: presentDocument(document) } });
  } catch (error) {
    try {
      await deleteImage(image.publicId);
    } catch (cleanupError) {
      console.error('Could not remove an unreferenced Cloudinary document image:', cleanupError.message);
    }
    throw error;
  }
});

const list = asyncHandler(async (req, res) => {
  const documents = await Document.find({ user: req.user.id }).select('-extractedText').sort({ createdAt: -1 }).limit(100);
  res.json({ success: true, data: { documents: documents.map(presentDocument) } });
});

const get = [
  param('id').isMongoId(),
  validate,
  asyncHandler(async (req, res) => {
    const document = await Document.findOne({ _id: req.params.id, user: req.user.id });
    if (!document) throw new ApiError(404, 'Saved document not found.');
    res.json({ success: true, data: { document: presentDocument(document) } });
  }),
];

const remove = [
  param('id').isMongoId(),
  validate,
  asyncHandler(async (req, res) => {
    const document = await Document.findOne({ _id: req.params.id, user: req.user.id });
    if (!document) throw new ApiError(404, 'Saved document not found.');
    try {
      await deleteImage(document.imagePublicId);
    } catch (error) {
      console.error('Could not remove the Cloudinary image for a saved document:', error.message);
      throw new ApiError(502, 'The saved document could not be deleted from Cloudinary. Please try again.');
    }
    await document.deleteOne();
    res.json({ success: true, message: 'Saved document deleted.' });
  }),
];

function presentDocument(document) {
  const data = document.toObject();
  if (document.imagePublicId) data.imageUrl = signedImageUrl(document.imagePublicId, document.imageFormat);
  delete data.imagePublicId;
  delete data.imageFormat;
  return data;
}

module.exports = { createValidation, create, list, get, remove, presentDocument };
