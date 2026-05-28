const mongoose = require('mongoose');

const pendingOrderSchema = new mongoose.Schema({
  orderId: { type: String, required: true, unique: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },

  type: {
    type: String,
    enum: ['cart', 'single'],
    required: true,
  },

  cart: { type: Array, default: [] }, // for cart type
  singleItem: { type: Object }, // for single item buy-now

  shippingAddress: {
    street: String,
    city: String,
    mobileNumber: String,
  },
  //
  subtotalAmount: { type: Number, default: 0 },
  discountAmount: { type: Number, default: 0 },
  couponCode: { type: String, trim: true, uppercase: true },

  total: Number,
  shippingFee: Number,
  includingShipping: Boolean,
  createdAt: { type: Date, default: Date.now },
});
module.exports = mongoose.model('PendingOrder', pendingOrderSchema);
