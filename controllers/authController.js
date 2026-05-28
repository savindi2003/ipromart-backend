const jsonwebtoken = require('jsonwebtoken');
const crypto = require('crypto');
const { promisify } = require('util');
const AppError = require('../utils/appError');
const catchAsync = require('../utils/catchAsync');
const Email = require('../utils/email');
const { createSendToken } = require('../utils/createSendToken');
const { getCookieOptions } = require('../utils/getCookieOptions');

exports.protect = (Model) =>
  catchAsync(async (req, res, next) => {
    let token;
    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith('Bearer')
    ) {
      token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies.jwt) {
      token = req.cookies.jwt;
    }

    if (!token) {
      return next(
        new AppError(
          'You are not logged in! Please log in to get access.',
          401,
        ),
      );
    }

    const decoded = await promisify(jsonwebtoken.verify)(
      token,
      process.env.JWT_SECRET,
    );

    const currentUser = await Model.findById(decoded.id);
    if (!currentUser) {
      return next(
        new AppError('The user belonging to this token no longer exists.', 401),
      );
    }

    if (currentUser.changedPasswordAfter?.(decoded.iat)) {
      return next(
        new AppError(
          'User recently changed password! Please log in again.',
          401,
        ),
      );
    }

    req.user = currentUser;
    res.locals.user = currentUser;
    next();
  });

exports.login = (Model) =>
  catchAsync(async (req, res, next) => {
    const { email, password } = req.body;

    if (!email || !password) {
      return next(new AppError('Please provide email and password!', 400));
    }

    const user = await Model.findOne({ email }).select('+password');
    if (!user || !(await user.correctPassword(password, user.password))) {
      return next(new AppError('Incorrect email or password', 401));
    }

    if (!user.role) {
      if (!user.emailVerified)
        return next(new AppError('Incorrect email or password', 401));
    }

    createSendToken(user, 200, res, user?.role);
  });

exports.handleForgotPassword = catchAsync(
  async ({
    model,
    email,
    req,
    res,
    next,
    redirectPath,
    emailType = 'customer',
  }) => {
    const user = await model.findOne({ email });
    if (!user || !user.emailVerified) {
      return next(
        new AppError(`No verified ${emailType} with that email.`, 404),
      );
    }

    const resetToken = user.createPasswordResetToken();
    await user.save({ validateBeforeSave: false });

    const resetURL =
      process.env.NODE_ENV === 'development'
        ? `http://localhost:3000${redirectPath}/${resetToken}`
        : `${req.protocol}://${req.get('host')}${redirectPath}/${resetToken}`;

    try {
      await new Email(user, resetURL).sendPasswordReset();
      res.status(200).json({
        status: 'success',
        message: 'Reset token sent to email',
      });
    } catch (err) {
      console.log(err);
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
      await user.save({ validateBeforeSave: false });
      return next(new AppError('Failed to send email. Try again later', 500));
    }
  },
);

exports.handleResetPassword = catchAsync(
  async ({ model, token, newPassword, newPasswordConfirm, res, next }) => {
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    const user = await model.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: Date.now() },
    });

    if (!user || !user.emailVerified) {
      return next(new AppError('Token is invalid or has expired', 400));
    }

    user.password = newPassword;
    user.passwordConfirm = newPasswordConfirm;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    await user.save();

    createSendToken(user, 200, res);
  },
);

exports.getMe = (req, res, next) => {
  req.params.id = req.user.id;
  next();
};

exports.updatePassword = (Model) =>
  catchAsync(async (req, res, next) => {
    //idea: 1) Get user from collection
    const user = await Model.findById(req.user.id).select('+password');
    //idea: 2) Check if update password is equal current password
    if (
      !(await user.correctPassword(req.body.passwordCurrent, user.password))
    ) {
      return next(new AppError('Your current password is wrong.', 401));
    }
    //idea: 3) If so, update password
    user.password = req.body.password;
    user.passwordConfirm = req.body.passwordConfirm;
    await user.save();

    //idea: 4) Log user in, send JWT
    createSendToken(user, 200, res, user?.role);
  });

// exports.logout = (req, res) => {
//   res.cookie('jwt', 'loggedout', {
//     expires: new Date(Date.now() + 10 * 1000),
//     httpOnly: true,
//   });
//   res.status(200).json({ status: 'success', message: 'Logged out' });
// };
// exports.logout = (req, res) => {
//   res.cookie('jwt', 'loggedout', {
//     expires: new Date(Date.now() + 10 * 1000),
//     httpOnly: true,
//     secure: process.env.NODE_ENV === 'production', //  match prod settings
//     sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax', //  match original
//   });

//   res.status(200).json({ status: 'success', message: 'Logged out' });
// };

exports.logout = (req, res) => {
  const opts = getCookieOptions();
  res.clearCookie('jwt', opts); // must match login attrs
  res.cookie('jwt', '', { ...opts, expires: new Date(0) }); // optional belt & suspenders
  res.set('Cache-Control', 'no-store');
  res.status(200).json({ status: 'success', message: 'Logged out' });
};
