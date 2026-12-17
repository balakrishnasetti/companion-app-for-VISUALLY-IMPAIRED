const mongoose = require('mongoose');

const mediaAssetSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  purpose: { type: String, enum: ['SCENE', 'OBSTACLES', 'CURRENCY'], required: true },
  publicId: { type: String, required: true, maxlength: 200 },
  format: { type: String, required: true, maxlength: 10 },
  bytes: { type: Number, required: true, min: 1, max: 5 * 1024 * 1024 },
}, { timestamps: true });

module.exports = mongoose.model('MediaAsset', mediaAssetSchema);
