const mongoose = require('mongoose');

const repairRequestSchema = new mongoose.Schema({
  customer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Customer',
    required: [true, 'Repairing must belong to a customer'],
  },
  brand: {
    type: String,
    required: [true, 'Repairing item must have a brand'],
  },
  model: {
    type: String,
    required: [true, 'Repairing item must have a model'],
  },
  device: {
    type: String,
    required: [true, 'Repairing item must have a device'],
  },
  problemDescription: {
    type: String,
    required: [true, 'Repairing item must have a Problem Description'],
  },
  serialNumber: {
    type: String,
  },
  photos: {
    type: [String],
    default: [],
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

// Pre-save hook to auto-update `updatedAt`
repairRequestSchema.pre('save', function (next) {
  this.updatedAt = Date.now();
  next();
});

repairRequestSchema.post('findOneAndDelete', async (doc) => {
  if (!doc) return;
  try {
    await mongoose.model('RepairJob').deleteOne({ request: doc._id });
  } catch (err) {
    console.error('Failed cascading delete of RepairJob:', err);
  }
});

const Repairing = mongoose.model('RepairRequest', repairRequestSchema);
module.exports = Repairing;
