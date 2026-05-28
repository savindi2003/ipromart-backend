const mongoose = require('mongoose');

const settingSchema = new mongoose.Schema({
  shippingFee: {
    type: Number,
    required: true,
    default: 0,
    min: [0, 'shipping fee must be positive number'],
  },
});

const Setting = mongoose.model('Setting', settingSchema);
module.exports = Setting;
