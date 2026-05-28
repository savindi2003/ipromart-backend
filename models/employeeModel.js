const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const employeeSchema = new mongoose.Schema({
  firstName: String,
  lastName: String,
  email: {
    type: String,
    required: [true, 'Employee must have an email'],
    unique: true,
    lowercase: true,
  },
  role: {
    type: String,
    enum: ['employee', 'admin'],
    default: 'employee',
  },
  photo: {
    type: String,
    default: 'default.jpg',
  },

  password: {
    type: String,
    required: [true, 'Employee must have a password'],
    minlength: [8, 'Password must be at least 8 characters'],
    select: false,
  },
  mobileNumber: {
    type: String,
    validate: [
      function (value) {
        //Note: Regular expression for Sri Lankan mobile numbers
        return /^07[0,1,2,5-8][0-9]{7}$/.test(value);
      },
      '{VALUE} is not a valid Sri Lankan mobile number',
    ],
    required: [true, 'Mobile number is required'],
  },
  passwordChangedAt: Date,
  passwordResetToken: String,
  passwordResetExpires: Date,
});

employeeSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});
employeeSchema.methods.correctPassword = async function (
  candidatePassword,
  userPassword,
) {
  return await bcrypt.compare(candidatePassword, userPassword);
  // return candidatePassword === userPassword;
};
employeeSchema.methods.createPasswordResetToken = function () {
  const resetToken = crypto.randomBytes(32).toString('hex');
  this.passwordResetToken = crypto
    .createHash('sha256')
    .update(resetToken)
    .digest('hex');

  this.passwordResetExpires = Date.now() + 10 * 60 * 1000;

  return resetToken;
};

module.exports = mongoose.model('Employee', employeeSchema);
