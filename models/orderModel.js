const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Customer',
    required: true,
  },
  orderId: {
    type: String,
    required: true,
    unique: true, // Important to prevent duplicate webhook processing
  },
  orderItems: [
    {
      product: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
        required: true,
      },

      name: { type: String, required: true },
      img: { type: String, required: true },
      quantity: {
        type: Number,
        required: true,
        min: [1, 'Minimum quantity is 1'],
      },
      priceAtPurchase: {
        type: Number,
        required: true,
      },
    },
  ],

  shippingAddress: {
    street: {
      type: String,
      required: [true, 'Street is required'],
    },
    city: {
      type: String,
      required: [true, 'City is required'],
    },
    mobileNumber: {
      type: String,
      match: [
        /^07[0,1,2,5-8][0-9]{7}$/,
        '{VALUE} is not a valid Sri Lankan mobile number',
      ],
      required: [true, 'Mobile number is required'],
    },
  },

  paymentMethod: {
    type: String,
    enum: ['Cash', 'Card', 'Bank Transfer'],
    default: 'Card',
  },

  paymentStatus: {
    type: String,
    enum: ['Pending', 'Paid', 'Failed'],
    default: 'Pending',
  },

  orderStatus: {
    type: String,
    enum: ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'],
    default: 'Pending',
  },
  orderStatusHistory: [
    {
      status: {
        type: String,
        enum: ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'],
      },
      changedAt: {
        type: Date,
        default: Date.now,
      },
    },
  ],

  isCancelled: {
    type: Boolean,
    default: false,
  },

  totalAmount: {
    type: Number,
    required: true,
  },

  shippingFee: {
    type: Number,
    default: 0,
  },
  //
  subtotalAmount: { type: Number, default: 0 },
  discountAmount: { type: Number, default: 0 },
  couponCode: { type: String, trim: true, uppercase: true },

  createdAt: {
    type: Date,
    default: Date.now,
  },
});
// orderSchema.pre('save', function (next) {
//   this.totalAmount =
//     this.orderItems.reduce(
//       (sum, item) => sum + item.quantity * item.priceAtPurchase,
//       0,
//     ) + this.shippingFee;
//   next();
// });

orderSchema.pre('save', function (next) {
  const subtotal =
    this.orderItems.reduce(
      (sum, item) => sum + item.quantity * item.priceAtPurchase,
      0,
    ) || 0;

  const discount = Number(this.discountAmount || 0);
  const shipping = Number(this.shippingFee || 0);

  this.subtotalAmount = subtotal;
  this.totalAmount = Math.max(0, subtotal - discount) + shipping;

  next();
});

orderSchema.pre('save', function (next) {
  if (
    this.isModified('orderStatus') &&
    (this.isNew || // always add initial status
      !this.orderStatusHistory.length ||
      this.orderStatus !== this.orderStatusHistory.at(-1).status)
  ) {
    this.orderStatusHistory.push({
      status: this.orderStatus,
      changedAt: new Date(),
    });
  }

  next();
});
orderSchema.methods.updateStatus = async function (newStatus) {
  this.orderStatus = newStatus;
  const order = await this.save(); // the pre-save hook handles history logging
  return order;
};

const Order = mongoose.model('Order', orderSchema);

module.exports = Order;
