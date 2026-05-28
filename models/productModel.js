const mongoose = require('mongoose');
const slugify = require('slugify');
const AppError = require('../utils/appError');

const productSchema = new mongoose.Schema({
  createdAt: {
    type: Date,
    default: Date.now,
  },
  name: {
    type: String,
    required: [true, 'A product must have a name'],
    unique: true,
    trim: true,
    maxLength: [40, 'A product name must have ≤ 40 characters'],
    minLength: [10, 'A product name must have ≥ 10 characters'],
  },
  slug: String,
  isUsed: {
    type: Boolean,
    required: [true, 'Product must be either used or brand new'],
  },
  price: {
    type: Number,
    required: [true, 'A product must have a price'],
  },
  priceDiscount: {
    type: Number,
    validate: {
      validator: function (val) {
        return val < this.price;
      },
      message: 'Discount must be less than the regular price',
    },
  },
  finalPrice: {
    type: Number,
    required: true,
    index: true,
  },
  description: {
    type: String,
    trim: true,
    required: [true, 'A product must have a description'],
  },
  imageCover: {
    type: String,
    required: [true, 'A product must have a cover image'],
  },
  images: [String],
  category: {
    required: [true, 'A product must have a category'],
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Category',
  },
  subcategory: {
    required: [true, 'A product must have a subcategory'],
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Subcategory',
  },

  warranty: {
    type: Number,
    min: [0, 'Warranty must be at least 0 months'],
    max: [60, 'Warranty cannot exceed 60 months'],
    validate: {
      validator: Number.isInteger,
      message: 'Warranty must be an integer (in months)',
    },
  },
  features: {
    type: [String],
    required: [true, 'At least one feature is required'],
    validate: {
      validator: function (arr) {
        return arr.length > 0;
      },
      message: 'Features array cannot be empty',
    },
  },
  availability: {
    type: Number,
    required: [true, 'Availability (stock) is required'],
    min: [0, 'Stock cannot be negative'],
    validate: {
      validator: Number.isInteger,
      message: 'Availability must be an integer',
    },
  },

  clicks: {
    type: Number,
    default: 0,
    min: [0, 'Clicks must be >= 0'],
    validate: {
      validator: (v) => Number.isInteger(v),
      message: 'Clicks must be an integer',
    },
  },
  ordersCount: {
    type: Number,
    default: 0,
    min: [0, 'ordersCount cannot be negative'],
  },
  unitsSold: {
    type: Number,
    default: 0,
    min: [0, 'unitsSold cannot be negative'],
  },
});

// 🧠 Auto-generate slug
productSchema.pre('save', function (next) {
  this.slug = slugify(this.name, { lower: true });
  next();
});

// 🧠 Compute finalPrice on save
productSchema.pre('save', function (next) {
  this.finalPrice = this.price - (this.priceDiscount || 0);
  next();
});

// 🧠 Compute finalPrice on update (e.g. via findOneAndUpdate)
productSchema.pre('findOneAndUpdate', async function (next) {
  const update = this.getUpdate();

  // Get updated or existing values
  const currentDoc = await this.model.findOne(this.getQuery());
  const price = update.price ?? currentDoc?.price;
  const priceDiscount = update.priceDiscount ?? currentDoc?.priceDiscount ?? 0;

  // Validate discount logic
  if (priceDiscount >= price) {
    return next(
      new AppError('Discount price must be less than regular price', 400),
    );
  }

  // Set finalPrice to be saved
  update.finalPrice = price - priceDiscount;
  this.setUpdate(update);

  next();
});

// 🧠 Remove product from all carts on deletion
productSchema.pre('findOneAndDelete', async function (next) {
  const productId = this.getQuery()._id;

  await mongoose.model('Cart').updateMany(
    {},
    {
      $pull: {
        cartItems: { product: productId },
      },
    },
  );

  next();
});

const Product = mongoose.model('Product', productSchema);
module.exports = Product;
