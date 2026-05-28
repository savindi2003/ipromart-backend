const mongoose = require('mongoose');

const { Schema, Types } = mongoose;

const RepairJobSchema = new Schema(
  {
    request: {
      type: Types.ObjectId,
      ref: 'RepairRequest',
      required: true,
      unique: true,
    },

    // denormalized for convenience
    customer: {
      type: Types.ObjectId,
      ref: 'Customer',
      required: true,
    },

    // workflow
    status: {
      type: String,
      enum: [
        'ACCEPTED',
        'IN_PROGRESS',
        'ON_HOLD',
        'READY_FOR_PICKUP',
        'COMPLETED',
        'CANCELLED',
      ],
      default: 'ACCEPTED',
    },

    paymentMethod: {
      type: String,
      enum: ['PAYHERE', 'CASH', 'BANK_TRANSFER'],
      default: 'PAYHERE',
    },

    paymentStatus: {
      type: String,
      enum: ['PENDING', 'PAID', 'FAILED'],
      default: 'PENDING',
    },

    amount: {
      type: Number,
      required: true,
    },

    shippingFee: {
      type: Number,
      default: 0,
    },
    paidAmount: {
      type: Number,
      default: 0,
    },
    note: String,
    completedAt: Date,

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
  },
  { timestamps: true }, // createdAt, updatedAt
);

RepairJobSchema.post('findOneAndDelete', async (doc) => {
  if (!doc) return;
  try {
    await mongoose.model('RepairRequest').deleteOne({ _id: doc.request });
  } catch (err) {
    // optional: log but don't block the response
    console.error('Failed cascading delete of RepairRequest:', err);
  }
});

RepairJobSchema.index({ customer: 1, createdAt: -1 });

module.exports = mongoose.model('RepairJob', RepairJobSchema);
