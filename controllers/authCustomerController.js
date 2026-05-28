const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jsonwebtoken = require('jsonwebtoken');
const { promisify } = require('util');

const catchAsync = require('../utils/catchAsync');
const prisma = require('../utils/prismaClient');
const Email = require('../utils/email');
const AppError = require('../utils/appError');
const { createSendToken } = require('../utils/createSendToken');

const { logout } = require('./authController'); // keep same logout

const hashSha256 = (val) =>
  crypto.createHash('sha256').update(val).digest('hex');

const makeEmailVerificationCode = () => {
  const rawCode = Math.floor(100000 + Math.random() * 900000).toString();
  return {
    rawCode,
    hashedCode: hashSha256(rawCode),
    expires: new Date(Date.now() + 10 * 60 * 1000),
  };
};

const makePasswordResetToken = () => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  return {
    rawToken,
    hashedToken: hashSha256(rawToken),
    expires: new Date(Date.now() + 10 * 60 * 1000),
  };
};

const withMongoId = (user) => ({ ...user, _id: user.id });

// ✅ protect (Prisma)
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

  const currentUser = await prisma.customer.findUnique({
    where: { id: decoded.id },
  });

  if (!currentUser || currentUser.active === false) {
    return next(
      new AppError('The user belonging to this token no longer exists.', 401),
    );
  }

  req.user = { ...currentUser, _id: currentUser.id }; // keep frontend unchanged
  res.locals.user = req.user;
  next();
});

// ✅ login (Prisma)
exports.login = catchAsync(async (req, res, next) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return next(new AppError('Please provide email and password!', 400));
  }

  const user = await prisma.customer.findUnique({
    where: { email },
  });

  if (!user) return next(new AppError('Incorrect email or password', 401));
  if (!user.emailVerified)
    return next(new AppError('Incorrect email or password', 401));

  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return next(new AppError('Incorrect email or password', 401));

  createSendToken(withMongoId(user), 200, res, 'customer');
});

// ✅ signup (Prisma) — same logic as your mongoose version
exports.signup = catchAsync(async (req, res, next) => {
  const {
    firstName,
    lastName,
    email,
    password,
    passwordConfirm,
    shippingAddresses,
  } = req.body;

  if (!email) return next(new AppError('Email is required', 400));
  if (!password || !passwordConfirm)
    return next(new AppError('Password and confirm are required', 400));
  if (password !== passwordConfirm)
    return next(new AppError('Passwords are not the same', 400));

  const existingCustomer = await prisma.customer.findUnique({
    where: { email },
  });

  const { rawCode, hashedCode, expires } = makeEmailVerificationCode();

  // Existing unverified user => overwrite fields and resend code
  if (existingCustomer) {
    if (existingCustomer.emailVerified) {
      return next(new AppError('Email already in use', 400));
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    await prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id: existingCustomer.id },
        data: {
          firstName,
          lastName,
          password: hashedPassword,
          emailVerificationCode: hashedCode,
          emailVerificationExpires: expires,
        },
      });

      if (Array.isArray(shippingAddresses) && shippingAddresses.length > 0) {
        await tx.shippingAddress.deleteMany({
          where: { customerId: existingCustomer.id },
        });
        await tx.shippingAddress.createMany({
          data: shippingAddresses.slice(0, 3).map((a) => ({
            street: a.street,
            city: a.city,
            mobileNumber: a.mobileNumber,
            isDefault: !!a.isDefault,
            customerId: existingCustomer.id,
          })),
        });
      }
    });

    const refreshed = await prisma.customer.findUnique({
      where: { id: existingCustomer.id },
    });
    await new Email(refreshed, rawCode).sendVerificationCode();

    return res.status(200).json({
      status: 'success',
      message: 'Verification code sent to your email',
    });
  }

  // New user
  const hashedPassword = await bcrypt.hash(password, 12);

  const firstAddr = shippingAddresses?.[0];
  if (!firstAddr?.street || !firstAddr?.city || !firstAddr?.mobileNumber) {
    return next(
      new AppError('Street, city, and mobile number are required', 400),
    );
  }

  const newCustomer = await prisma.customer.create({
    data: {
      firstName,
      lastName,
      email,
      password: hashedPassword,
      emailVerificationCode: hashedCode,
      emailVerificationExpires: expires,
      shippingAddresses: {
        create: [
          {
            street: firstAddr.street,
            city: firstAddr.city,
            mobileNumber: firstAddr.mobileNumber,
            isDefault: true,
          },
        ],
      },
    },
  });

  await new Email(newCustomer, rawCode).sendVerificationCode();

  res.status(201).json({
    status: 'success',
    message: 'Verification code sent to your email',
  });
});

// ✅ verifyEmail (Prisma)
exports.verifyEmail = catchAsync(async (req, res, next) => {
  const { email, code } = req.body;
  if (!email || !code)
    return next(new AppError('Email and code are required', 400));

  const enteredHash = hashSha256(code);

  const customer = await prisma.customer.findUnique({ where: { email } });

  if (
    !customer ||
    customer.emailVerificationCode !== enteredHash ||
    !customer.emailVerificationExpires ||
    customer.emailVerificationExpires < new Date()
  ) {
    return next(new AppError('Invalid or expired verification code', 401));
  }

  await prisma.$transaction(async (tx) => {
    // clear + verify
    await tx.customer.update({
      where: { id: customer.id },
      data: {
        emailVerified: true,
        emailVerificationCode: null,
        emailVerificationExpires: null,
      },
    });

    await tx.shippingAddress.updateMany({
      where: { customerId: customer.id },
      data: { isDefault: false },
    });

    const first = await tx.shippingAddress.findFirst({
      where: { customerId: customer.id },
      orderBy: { id: 'asc' },
    });

    if (first) {
      await tx.shippingAddress.update({
        where: { id: first.id },
        data: { isDefault: true },
      });
    }
  });

  const fresh = await prisma.customer.findUnique({
    where: { id: customer.id },
  });

  const url = `${req.protocol}://${req.get('host')}/me`;
  await new Email(fresh, url).sendWelcome();

  createSendToken(withMongoId(fresh), 201, res, 'customer');
});

//  resendEmailVerificationCode (Prisma)
exports.resendEmailVerificationCode = catchAsync(async (req, res, next) => {
  const { email } = req.body;

  const customer = await prisma.customer.findUnique({ where: { email } });
  if (!customer)
    return next(new AppError('No customer found with that email', 404));
  if (customer.emailVerified)
    return next(new AppError('Email is already verified.', 400));

  const { rawCode, hashedCode, expires } = makeEmailVerificationCode();

  await prisma.customer.update({
    where: { id: customer.id },
    data: {
      emailVerificationCode: hashedCode,
      emailVerificationExpires: expires,
    },
  });

  await new Email(customer, rawCode).sendVerificationCode();

  res.status(200).json({
    status: 'success',
    message: 'Verification code resent to your email',
  });
});

//  forgotPassword (Prisma) — same logic
exports.forgotPassword = catchAsync(async (req, res, next) => {
  const { email } = req.body;

  const user = await prisma.customer.findUnique({ where: { email } });
  if (!user || !user.emailVerified) {
    return next(new AppError('No verified customer with that email.', 404));
  }

  const { rawToken, hashedToken, expires } = makePasswordResetToken();

  await prisma.customer.update({
    where: { id: user.id },
    data: { passwordResetToken: hashedToken, passwordResetExpires: expires },
  });

  const resetURL =
    process.env.NODE_ENV === 'development'
      ? `http://localhost:3000/auth/reset-password/${rawToken}`
      : `${req.protocol}://${req.get('host')}/auth/reset-password/${rawToken}`;

  try {
    await new Email(user, resetURL).sendPasswordReset();
    res.status(200).json({
      status: 'success',
      message: 'Reset token sent to email',
    });
  } catch (err) {
    await prisma.customer.update({
      where: { id: user.id },
      data: { passwordResetToken: null, passwordResetExpires: null },
    });
    return next(new AppError('Failed to send email. Try again later', 500));
  }
});

//  resetPassword (Prisma)
exports.resetPassword = catchAsync(async (req, res, next) => {
  const { token } = req.params;
  const { password, passwordConfirm } = req.body;

  if (!password || !passwordConfirm)
    return next(new AppError('Password and confirm are required', 400));
  if (password !== passwordConfirm)
    return next(new AppError('Passwords are not the same', 400));

  const hashedToken = hashSha256(token);

  const user = await prisma.customer.findFirst({
    where: {
      passwordResetToken: hashedToken,
      passwordResetExpires: { gt: new Date() },
    },
  });

  if (!user || !user.emailVerified) {
    return next(new AppError('Token is invalid or has expired', 400));
  }

  const hashedPassword = await bcrypt.hash(password, 12);

  const updated = await prisma.customer.update({
    where: { id: user.id },
    data: {
      password: hashedPassword,
      passwordResetToken: null,
      passwordResetExpires: null,
    },
  });

  createSendToken(withMongoId(updated), 200, res, 'customer');
});

//  updatePassword (Prisma)
exports.updateCustomerPassword = catchAsync(async (req, res, next) => {
  const { passwordCurrent, password, passwordConfirm } = req.body;

  const user = await prisma.customer.findUnique({
    where: { id: req.user.id },
  });

  if (!user) return next(new AppError('User not found', 404));

  const ok = await bcrypt.compare(passwordCurrent, user.password);
  if (!ok) return next(new AppError('Your current password is wrong.', 401));

  if (!password || !passwordConfirm)
    return next(new AppError('Password and confirm are required', 400));
  if (password !== passwordConfirm)
    return next(new AppError('Passwords are not the same', 400));

  const hashedPassword = await bcrypt.hash(password, 12);

  const updated = await prisma.customer.update({
    where: { id: user.id },
    data: { password: hashedPassword },
  });

  createSendToken(withMongoId(updated), 200, res, 'customer');
});

// keep same logout export
exports.logout = logout;
