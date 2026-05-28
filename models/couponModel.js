const mongoose = require('mongoose');

const couponSchema = new mongoose.Schema({
  code: {
    type: String,
    required: [true, 'Coupon code is required'],
    unique: true,
    trim: true,
    uppercase: true,
  },
  minSubtotal: {
    type: Number,
    required: true,
    min: [0, 'minSubtotal must be >= 0'],
    default: 0,
  },
  discountAmount: {
    type: Number,
    required: true,
    min: [0, 'discountAmount must be >= 0'],
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Coupon', couponSchema);
