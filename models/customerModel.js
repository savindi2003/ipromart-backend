const mongoose = require('mongoose');
const validator = require('validator');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const customerSchema = new mongoose.Schema({
  // fullName: {
  //   type: String,
  //   required: [true, 'A customer must have a full name'],
  // },

  firstName: {
    type: String,
    required: [true, 'A customer must have a first name'],
  },
  lastName: {
    type: String,
    required: [true, 'A customer must have a last name'],
  },
  email: {
    type: String,
    unique: true,
    lowercase: true,
    validate: [validator.isEmail, 'Please provide a valid email'],
  },
  shippingAddresses: {
    type: [
      {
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
        isDefault: {
          type: Boolean,
          default: false,
          validate: [
            function (val) {
              if (!Array.isArray(val)) return true;
              const defaultCount = val.filter((addr) => addr.isDefault).length;
              return defaultCount <= 1;
            },
            'Only one shipping address can be set as default',
          ],
        },
      },
    ],
    validate: [
      function (val) {
        return val.length <= 3;
      },
      'You can only have up to 3 shipping addresses',
    ],
  },
  photo: {
    type: String,
    default: '/default-user.png',
  },
  password: {
    type: String,
    required: [true, 'Please provide a password'],
    minlength: [8, 'Password must be at least 8 characters'],
    select: false,
  },
  passwordConfirm: {
    type: String,
    required: [true, 'Please confirm your password'],
    validate: [
      function (el) {
        return el === this.password;
      },
      'Passwords are not the same',
    ],
  },
  emailVerified: {
    type: Boolean,
    default: false,
  },
  passwordChangedAt: Date,
  passwordResetToken: String,
  passwordResetExpires: Date,
  emailVerificationCode: String,
  emailVerificationExpires: Date,
  active: {
    type: Boolean,
    default: true,
    select: false,
  },
});
customerSchema.pre(/^find/, function (next) {
  this.find({ active: { $ne: false } });
  next();
});

// customerSchema.pre('save', function (next) {
//   this.passwordConfirm = undefined;
//   next();
// });

customerSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  this.passwordConfirm = undefined;
  next();
});

// customerSchema.methods.createEmailVerificationCode = function () {
//   const verificationCode = Math.floor(
//     100000 + Math.random() * 900000,
//   ).toString();
//   this.emailVerificationCode = verificationCode;
//   this.emailVerificationExpires = Date.now() + 10 * 60 * 1000; // 10 minutes

//   return verificationCode;
// };
customerSchema.methods.correctPassword = async function (
  candidatePassword,
  userPassword,
) {
  return await bcrypt.compare(candidatePassword, userPassword);
};

// customerSchema.methods.changedPasswordAfter = function (JWTTimeStamp) {
//   if (this.passwordChangedAt) {
//     const changedTimestamp = parseInt(
//       this.passwordChangedAt.getTime() / 1000,
//       10,
//     );
//     return JWTTimeStamp < changedTimestamp;
//   }
//   return false;
// };
customerSchema.methods.createEmailVerificationCode = function () {
  const rawCode = Math.floor(100000 + Math.random() * 900000).toString();

  // Save hashed version to DB
  this.emailVerificationCode = crypto
    .createHash('sha256')
    .update(rawCode)
    .digest('hex');

  this.emailVerificationExpires = Date.now() + 10 * 60 * 1000;

  return rawCode; // You return the raw code to send via email
};

customerSchema.methods.createPasswordResetToken = function () {
  const resetToken = crypto.randomBytes(32).toString('hex');
  this.passwordResetToken = crypto
    .createHash('sha256')
    .update(resetToken)
    .digest('hex');

  this.passwordResetExpires = Date.now() + 10 * 60 * 1000;

  return resetToken;
};
const Customer = mongoose.model('Customer', customerSchema);

module.exports = Customer;
