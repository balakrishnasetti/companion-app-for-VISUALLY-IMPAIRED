const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const ApiError = require('../utils/ApiError');

const maxUploadMb = Number(process.env.UPLOAD_MAX_MB || 250);
if (!Number.isSafeInteger(maxUploadMb) || maxUploadMb <= 0) {
  throw new Error('UPLOAD_MAX_MB must be a positive whole number.');
}

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req) => req.user.id,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many photo uploads. Please wait before uploading again.' },
});

const receiveImage = multer({
  storage: multer.diskStorage({
    destination: os.tmpdir(),
    filename: (req, file, callback) => callback(null, `bala-${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: {
    fileSize: maxUploadMb * 1024 * 1024,
    files: 1,
    fields: 6,
    fieldSize: 64 * 1024,
    fieldNameSize: 100,
  },
  fileFilter: (req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      callback(new ApiError(400, 'Choose a JPEG, PNG, or WebP photo.'));
      return;
    }
    callback(null, true);
  },
});

function cleanupTemporaryFile(filePath) {
  fs.unlink(filePath).catch((error) => {
    if (error.code !== 'ENOENT') console.error('Could not remove a temporary image upload:', error.message);
  });
}

function parseImage(req, res, next) {
  receiveImage.single('image')(req, res, (error) => {
    if (error) {
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        next(new ApiError(413, `Photo uploads must be ${maxUploadMb} MB or smaller.`));
        return;
      }
      next(error);
      return;
    }
    if (req.file) {
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        cleanupTemporaryFile(req.file.path);
      };
      res.once('finish', cleanup);
      res.once('close', cleanup);
    }
    next();
  });
}

module.exports = [uploadLimiter, parseImage];
