const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jsonwebtoken = require('jsonwebtoken');
const { promisify } = require('util');

const prisma = require('../utils/prismaClient');
const AppError = require('../utils/appError');
const catchAsync = require('../utils/catchAsync');
const Email = require('../utils/email');
const { createSendToken } = require('../utils/createSendToken');
const { logout } = require('./authController');

const hashSha256 = (val) =>
  crypto.createHash('sha256').update(val).digest('hex');

const makePasswordResetToken = () => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  return {
    rawToken,
    hashedToken: hashSha256(rawToken),
    expires: new Date(Date.now() + 10 * 60 * 1000),
  };
};

exports.restrictTo =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(
        new AppError('You do not have permission to perform this action', 403),
      );
    }
    next();
  };

exports.protect = catchAsync(async (req, res, next) => {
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
      new AppError('You are not logged in! Please log in to get access.', 401),
    );
  }

  const decoded = await promisify(jsonwebtoken.verify)(
    token,
    process.env.JWT_SECRET,
  );

  const currentUser = await prisma.employee.findUnique({
    where: { id: decoded.id },
  });

  if (!currentUser) {
    return next(
      new AppError('The user belonging to this token no longer exists.', 401),
    );
  }

  // keep mongoose-like user shape
  req.user = { ...currentUser, _id: currentUser.id };
  res.locals.user = req.user;

  next();
});

exports.login = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return next(new AppError('Please provide email and password!', 400));
  }

  const user = await prisma.employee.findUnique({
    where: { email },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      photo: true,
      mobileNumber: true,
      password: true,
      passwordChangedAt: true,
      passwordResetToken: true,
      passwordResetExpires: true,
    },
  });

  if (!user || !(await bcrypt.compare(password, user.password))) {
    return next(new AppError('Incorrect email or password', 401));
  }

  const safeUser = { ...user, _id: user.id };
  // createSendToken removes password if present
  createSendToken(safeUser, 200, res, user.role);
});

exports.forgotPassword = catchAsync(async (req, res, next) => {
  const { email } = req.body;

  const user = await prisma.employee.findUnique({ where: { email } });
  if (!user) {
    return next(new AppError('No verified employee with that email.', 404));
  }

  const { rawToken, hashedToken, expires } = makePasswordResetToken();

  await prisma.employee.update({
    where: { id: user.id },
    data: {
      passwordResetToken: hashedToken,
      passwordResetExpires: expires,
    },
  });

  const redirectPath = '/admin/reset-password';
  const resetURL =
    process.env.NODE_ENV === 'development'
      ? `http://localhost:3000${redirectPath}/${rawToken}`
      : `${req.protocol}://${req.get('host')}${redirectPath}/${rawToken}`;

  try {
    await new Email(user, resetURL).sendPasswordReset();
    res.status(200).json({
      status: 'success',
      message: 'Reset token sent to email',
    });
  } catch (err) {
    await prisma.employee.update({
      where: { id: user.id },
      data: {
        passwordResetToken: null,
        passwordResetExpires: null,
      },
    });
    return next(new AppError('Failed to send email. Try again later', 500));
  }
});

exports.resetPassword = catchAsync(async (req, res, next) => {
  const hashedToken = hashSha256(req.params.token);

  const user = await prisma.employee.findFirst({
    where: {
      passwordResetToken: hashedToken,
      passwordResetExpires: { gt: new Date() },
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      photo: true,
      mobileNumber: true,
    },
  });

  if (!user) {
    return next(new AppError('Token is invalid or has expired', 400));
  }

  const newPassword = req.body.password;
  const newPasswordConfirm = req.body.passwordConfirm;

  // keep it same/simple (frontend should send matching)
  if (!newPassword || !newPasswordConfirm) {
    return next(
      new AppError('Please provide password and passwordConfirm', 400),
    );
  }

  const hashedPw = await bcrypt.hash(newPassword, 12);

  const updated = await prisma.employee.update({
    where: { id: user.id },
    data: {
      password: hashedPw,
      passwordResetToken: null,
      passwordResetExpires: null,
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      photo: true,
      mobileNumber: true,
    },
  });

  createSendToken({ ...updated, _id: updated.id }, 200, res, updated.role);
});

exports.updateEmployeePassword = catchAsync(async (req, res, next) => {
  const user = await prisma.employee.findUnique({
    where: { id: req.user.id },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      photo: true,
      mobileNumber: true,
      password: true,
    },
  });

  if (!user) return next(new AppError('Employee not found.', 404));

  if (!(await bcrypt.compare(req.body.passwordCurrent, user.password))) {
    return next(new AppError('Your current password is wrong.', 401));
  }

  const newPassword = req.body.password;
  const newPasswordConfirm = req.body.passwordConfirm;

  if (!newPassword || !newPasswordConfirm) {
    return next(
      new AppError('Please provide password and passwordConfirm', 400),
    );
  }

  const hashedPw = await bcrypt.hash(newPassword, 12);

  const updated = await prisma.employee.update({
    where: { id: user.id },
    data: { password: hashedPw },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      role: true,
      photo: true,
      mobileNumber: true,
    },
  });

  createSendToken({ ...updated, _id: updated.id }, 200, res, updated.role);
});

exports.logout = logout;
