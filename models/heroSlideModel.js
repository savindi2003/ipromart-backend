// models/heroSlideModel.js
const mongoose = require('mongoose');

const heroSlideSchema = new mongoose.Schema(
  {
    title: { type: String, required: [true, 'Hero slide must have an title'] },
    image: {
      type: String,
      required: [true, 'Hero slide must have an image'],
    },
    order: {
      type: Number,
      required: true,
      unique: true,
      min: [1, 'Hero slide must be 1 - 10 order numbers'],
      max: [10, 'Hero slide must be 1 - 10 order numbers'],
    },
    link: {
      type: String,
      default: '',
    },
  },
  { timestamps: true },
);

const HeroSlide = mongoose.model('HeroSlide', heroSlideSchema);
module.exports = HeroSlide;
