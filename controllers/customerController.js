const bcrypt = require('bcryptjs');
const prisma = require('../utils/prismaClient');
const catchAsync = require('../utils/catchAsync');
const {
  uploadUserPhoto,
  processUserPhoto,
} = require('../utils/uploadUserPhoto');
const { getMe } = require('./authController');
const AppError = require('../utils/appError');
const PrismaAPIFeatures = require('../utils/prismaApiFeatures');

//  deep map Prisma `id` -> Mongo `_id`
const mapIdsDeep = (value) => {
  if (Array.isArray(value)) return value.map(mapIdsDeep);
  if (value && typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach((key) => {
      const v = value[key];
      if (key === 'id') out._id = mapIdsDeep(v);
      else out[key] = mapIdsDeep(v);
    });
    return out;
  }
  return value;
};

const filterObj = (obj, ...allowedFields) => {
  const newObj = {};
  Object.keys(obj).forEach((el) => {
    if (allowedFields.includes(el)) newObj[el] = obj[el];
  });
  return newObj;
};

const SL_MOBILE_REGEX = /^07[0,1,2,5-8][0-9]{7}$/;

const customerSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  shippingAddresses: {
    select: {
      id: true,
      street: true,
      city: true,
      mobileNumber: true,
      isDefault: true,
      customerId: true,
    },
  },
  photo: true,
  emailVerified: true,
  passwordChangedAt: true,
  passwordResetToken: true,
  passwordResetExpires: true,
  emailVerificationCode: true,
  emailVerificationExpires: true,
  // ❌ password and active are NOT selected (matches Mongoose select:false)
};

const requireActiveCustomer = async (id) => {
  const customer = await prisma.customer.findFirst({
    where: { id, active: { not: false } },
    select: customerSelect,
  });
  return customer;
};

// ------------------ ME (customer) ------------------

exports.updateMe = catchAsync(async (req, res, next) => {
  const filteredBody = filterObj(
    req.body,
    'photo',
    'firstName',
    'lastName',
    'shippingAddresses',
  );

  const incomingAddresses = filteredBody.shippingAddresses;

  const updatedCustomer = await prisma.$transaction(async (tx) => {
    // Ensure active customer exists (like Mongoose pre(/^find/) filter)
    const exists = await tx.customer.findFirst({
      where: { id: req.user.id, active: { not: false } },
      select: { id: true },
    });

    if (!exists) return null;

    // Update scalar fields
    await tx.customer.update({
      where: { id: req.user.id },
      data: {
        ...(filteredBody.photo !== undefined
          ? { photo: filteredBody.photo }
          : {}),
        ...(filteredBody.firstName !== undefined
          ? { firstName: filteredBody.firstName }
          : {}),
        ...(filteredBody.lastName !== undefined
          ? { lastName: filteredBody.lastName }
          : {}),
      },
    });

    // Replace shipping addresses ONLY if user sent them
    if (incomingAddresses !== undefined) {
      if (!Array.isArray(incomingAddresses)) {
        throw new AppError(
          'Invalid input data: shippingAddresses must be an array',
          400,
        );
      }

      if (incomingAddresses.length > 3) {
        throw new AppError('You can only have up to 3 shipping addresses', 400);
      }

      const defaultCount = incomingAddresses.filter((a) => a?.isDefault).length;
      if (defaultCount > 1) {
        throw new AppError(
          'Only one shipping address can be set as default',
          400,
        );
      }

      for (const a of incomingAddresses) {
        if (!a?.street || !a?.city || !a?.mobileNumber) {
          throw new AppError(
            'Street, city, and mobile number are required',
            400,
          );
        }
        if (!SL_MOBILE_REGEX.test(a.mobileNumber)) {
          throw new AppError(
            `${a.mobileNumber} is not a valid Sri Lankan mobile number`,
            400,
          );
        }
      }

      await tx.shippingAddress.deleteMany({
        where: { customerId: req.user.id },
      });

      if (incomingAddresses.length) {
        await tx.shippingAddress.createMany({
          data: incomingAddresses.map((a) => ({
            street: a.street,
            city: a.city,
            mobileNumber: a.mobileNumber,
            isDefault: !!a.isDefault,
            customerId: req.user.id,
          })),
        });
      }
    }

    return tx.customer.findUnique({
      where: { id: req.user.id },
      select: customerSelect,
    });
  });

  if (!updatedCustomer) {
    return next(new AppError('Customer not found', 404));
  }

  res.status(200).json({
    status: 'success',
    message: 'Customer data successfully updated',
    data: {
      customer: mapIdsDeep(updatedCustomer),
    },
  });
});

// Note: upload photo middleware same as before
exports.uploadCustomerPhoto = uploadUserPhoto;
exports.processCustomerPhoto = processUserPhoto('customer');

// Note: getMe middleware same as before
exports.getMe = getMe;

// ------------------ Admin / Shared ------------------

exports.getAllCustomers = catchAsync(async (req, res) => {
  // mimic Mongoose pre(/^find/) => active != false
  const features = new PrismaAPIFeatures(req.query, {
    defaultWhere: { active: { not: false } },
    containsFields: ['firstName', 'lastName', 'email'],
    defaultOrderBy: [{ id: 'desc' }],
  })
    .filter()
    .sort()
    .limitFields()
    .paginate();

  // keep select:false behavior (never allow password/active via fields)
  if (features.args.select) {
    delete features.args.select.password;
    delete features.args.select.active;
  } else {
    features.args.select = customerSelect;
  }

  const total = await prisma.customer.count({ where: features.args.where });
  const doc = await prisma.customer.findMany(features.args);

  res.status(200).json({
    status: 'success',
    total,
    results: doc.length,
    data: {
      data: mapIdsDeep(doc),
    },
  });
});

exports.createCustomer = catchAsync(async (req, res, next) => {
  const data = { ...req.body };

  if (data.password) {
    data.password = await bcrypt.hash(data.password, 12);
  }

  // If admin sends shippingAddresses array, create them
  const { shippingAddresses } = data;
  delete data.shippingAddresses;

  const created = await prisma.$transaction(async (tx) => {
    const customer = await tx.customer.create({
      data: {
        ...data,
        ...(shippingAddresses && Array.isArray(shippingAddresses)
          ? {
              shippingAddresses: {
                create: shippingAddresses.slice(0, 3).map((a) => ({
                  street: a.street,
                  city: a.city,
                  mobileNumber: a.mobileNumber,
                  isDefault: !!a.isDefault,
                })),
              },
            }
          : {}),
      },
      select: customerSelect,
    });
    return customer;
  });

  res.status(201).json({
    status: 'success',
    data: {
      data: mapIdsDeep(created),
    },
  });
});

exports.getCustomer = catchAsync(async (req, res, next) => {
  const customer = await requireActiveCustomer(req.params.id);

  if (!customer) {
    return next(new AppError('No document found with that ID', 404));
  }

  res.status(200).json({
    status: 'success',
    data: {
      data: mapIdsDeep(customer),
    },
  });
});

exports.updateCustomer = catchAsync(async (req, res, next) => {
  const { id } = req.params;

  const exists = await prisma.customer.findFirst({
    where: { id, active: { not: false } },
    select: { id: true },
  });

  if (!exists) return next(new AppError('No document found with that ID', 404));

  const data = { ...req.body };

  // If admin tries to replace shippingAddresses via updateCustomer (allowed in Mongoose)
  const { shippingAddresses } = data;
  delete data.shippingAddresses;

  const updated = await prisma.$transaction(async (tx) => {
    await tx.customer.update({
      where: { id },
      data,
    });

    if (shippingAddresses !== undefined) {
      if (!Array.isArray(shippingAddresses)) {
        throw new AppError(
          'Invalid input data: shippingAddresses must be an array',
          400,
        );
      }
      if (shippingAddresses.length > 3) {
        throw new AppError('You can only have up to 3 shipping addresses', 400);
      }
      const defaultCount = shippingAddresses.filter((a) => a?.isDefault).length;
      if (defaultCount > 1) {
        throw new AppError(
          'Only one shipping address can be set as default',
          400,
        );
      }

      await tx.shippingAddress.deleteMany({ where: { customerId: id } });

      if (shippingAddresses.length) {
        await tx.shippingAddress.createMany({
          data: shippingAddresses.map((a) => ({
            street: a.street,
            city: a.city,
            mobileNumber: a.mobileNumber,
            isDefault: !!a.isDefault,
            customerId: id,
          })),
        });
      }
    }

    return tx.customer.findUnique({ where: { id }, select: customerSelect });
  });

  res.status(200).json({
    status: 'success',
    data: { data: mapIdsDeep(updated) },
  });
});

exports.deleteCustomer = catchAsync(async (req, res, next) => {
  const { id } = req.params;

  const exists = await prisma.customer.findFirst({
    where: { id, active: { not: false } },
    select: { id: true },
  });

  if (!exists) return next(new AppError('No document found with that ID', 404));

  await prisma.customer.delete({ where: { id } });

  res.status(204).json({
    status: 'success',
    data: null,
  });
});

// ------------------ Shipping Addresses (customer) ------------------

exports.createShippingAddress = catchAsync(async (req, res, next) => {
  const { street, city, mobileNumber, isDefault } = req.body;

  if (!street || !city || !mobileNumber) {
    return res.status(400).json({
      status: 'fail',
      message: 'Street, city, and mobile number are required',
    });
  }

  if (!SL_MOBILE_REGEX.test(mobileNumber)) {
    return res.status(400).json({
      status: 'fail',
      message: `${mobileNumber} is not a valid Sri Lankan mobile number`,
    });
  }

  const customerExists = await prisma.customer.findFirst({
    where: { id: req.user.id, active: { not: false } },
    select: { id: true },
  });

  if (!customerExists) {
    return res.status(404).json({
      status: 'fail',
      message: 'Customer not found',
    });
  }

  const count = await prisma.shippingAddress.count({
    where: { customerId: req.user.id },
  });

  if (count >= 3) {
    return res.status(400).json({
      status: 'fail',
      message: 'You can only add up to 3 shipping addresses',
    });
  }

  await prisma.$transaction(async (tx) => {
    if (isDefault) {
      await tx.shippingAddress.updateMany({
        where: { customerId: req.user.id },
        data: { isDefault: false },
      });
    }

    await tx.shippingAddress.create({
      data: {
        street,
        city,
        mobileNumber,
        isDefault: !!isDefault,
        customerId: req.user.id,
      },
    });
  });

  const addresses = await prisma.shippingAddress.findMany({
    where: { customerId: req.user.id },
    select: {
      id: true,
      street: true,
      city: true,
      mobileNumber: true,
      isDefault: true,
    },
  });

  res.status(201).json({
    status: 'success',
    message: 'Shipping address added',
    data: {
      shippingAddresses: mapIdsDeep(addresses),
    },
  });
});

exports.getShippingAddresses = catchAsync(async (req, res, next) => {
  const customerExists = await prisma.customer.findFirst({
    where: { id: req.user.id, active: { not: false } },
    select: { id: true },
  });

  if (!customerExists) {
    return res.status(404).json({
      status: 'fail',
      message: 'Customer not found',
    });
  }

  const addresses = await prisma.shippingAddress.findMany({
    where: { customerId: req.user.id },
    select: {
      id: true,
      street: true,
      city: true,
      mobileNumber: true,
      isDefault: true,
    },
  });

  res.status(200).json({
    status: 'success',
    data: {
      shippingAddresses: mapIdsDeep(addresses),
    },
  });
});

exports.getShippingAddress = catchAsync(async (req, res, next) => {
  const customerExists = await prisma.customer.findFirst({
    where: { id: req.user.id, active: { not: false } },
    select: { id: true },
  });

  if (!customerExists) {
    return res.status(404).json({
      status: 'fail',
      message: 'Customer not found',
    });
  }

  const address = await prisma.shippingAddress.findFirst({
    where: { id: req.params.addressId, customerId: req.user.id },
    select: {
      id: true,
      street: true,
      city: true,
      mobileNumber: true,
      isDefault: true,
    },
  });

  if (!address) {
    return res.status(404).json({
      status: 'fail',
      message: 'Shipping address not found',
    });
  }

  res.status(200).json({
    status: 'success',
    data: {
      shippingAddress: mapIdsDeep(address),
    },
  });
});

exports.updateShippingAddress = catchAsync(async (req, res, next) => {
  const { addressId } = req.params;
  const { street, city, mobileNumber, isDefault } = req.body;

  const customerExists = await prisma.customer.findFirst({
    where: { id: req.user.id, active: { not: false } },
    select: { id: true },
  });

  if (!customerExists) {
    return res.status(404).json({
      status: 'fail',
      message: 'Customer not found',
    });
  }

  const existing = await prisma.shippingAddress.findFirst({
    where: { id: addressId, customerId: req.user.id },
  });

  if (!existing) {
    return res.status(404).json({
      status: 'fail',
      message: 'Shipping address not found',
    });
  }

  if (mobileNumber !== undefined && !SL_MOBILE_REGEX.test(mobileNumber)) {
    return res.status(400).json({
      status: 'fail',
      message: `${mobileNumber} is not a valid Sri Lankan mobile number`,
    });
  }

  await prisma.$transaction(async (tx) => {
    if (isDefault === true) {
      await tx.shippingAddress.updateMany({
        where: { customerId: req.user.id },
        data: { isDefault: false },
      });
    }

    await tx.shippingAddress.update({
      where: { id: addressId },
      data: {
        ...(street !== undefined ? { street } : {}),
        ...(city !== undefined ? { city } : {}),
        ...(mobileNumber !== undefined ? { mobileNumber } : {}),
        ...(isDefault === true ? { isDefault: true } : {}),
      },
    });
  });

  const updated = await prisma.shippingAddress.findUnique({
    where: { id: addressId },
    select: {
      id: true,
      street: true,
      city: true,
      mobileNumber: true,
      isDefault: true,
    },
  });

  res.status(200).json({
    status: 'success',
    message: 'Shipping address updated',
    data: {
      shippingAddress: mapIdsDeep(updated),
    },
  });
});

exports.deleteShippingAddress = catchAsync(async (req, res, next) => {
  const { addressId } = req.params;

  const customerExists = await prisma.customer.findFirst({
    where: { id: req.user.id, active: { not: false } },
    select: { id: true },
  });

  if (!customerExists) {
    return res.status(404).json({
      status: 'fail',
      message: 'Customer not found',
    });
  }

  const address = await prisma.shippingAddress.findFirst({
    where: { id: addressId, customerId: req.user.id },
    select: { id: true, isDefault: true },
  });

  if (!address) {
    return res.status(404).json({
      status: 'fail',
      message: 'Shipping address not found',
    });
  }

  // ❌ Prevent deletion if it's the default address
  if (address.isDefault) {
    return res.status(400).json({
      status: 'fail',
      message: 'Cannot delete the default shipping address',
    });
  }

  await prisma.shippingAddress.delete({ where: { id: addressId } });

  res.status(204).json({
    status: 'success',
    message: 'Shipping address deleted',
    data: null,
  });
});

// ------------------ Shipping Addresses (admin) ------------------

exports.updateShippingAddressById = catchAsync(async (req, res, next) => {
  const { id, addressId } = req.params;
  const { street, city, mobileNumber, isDefault } = req.body;

  const customerExists = await prisma.customer.findFirst({
    where: { id, active: { not: false } },
    select: { id: true },
  });

  if (!customerExists) {
    return res.status(404).json({
      status: 'fail',
      message: 'Customer not found',
    });
  }

  const existing = await prisma.shippingAddress.findFirst({
    where: { id: addressId, customerId: id },
  });

  if (!existing) {
    return res.status(404).json({
      status: 'fail',
      message: 'Shipping address not found',
    });
  }

  if (mobileNumber !== undefined && !SL_MOBILE_REGEX.test(mobileNumber)) {
    return res.status(400).json({
      status: 'fail',
      message: `${mobileNumber} is not a valid Sri Lankan mobile number`,
    });
  }

  await prisma.$transaction(async (tx) => {
    if (isDefault === true) {
      await tx.shippingAddress.updateMany({
        where: { customerId: id },
        data: { isDefault: false },
      });
    }

    await tx.shippingAddress.update({
      where: { id: addressId },
      data: {
        ...(street !== undefined ? { street } : {}),
        ...(city !== undefined ? { city } : {}),
        ...(mobileNumber !== undefined ? { mobileNumber } : {}),
        ...(isDefault === true ? { isDefault: true } : {}),
      },
    });
  });

  const updated = await prisma.shippingAddress.findUnique({
    where: { id: addressId },
    select: {
      id: true,
      street: true,
      city: true,
      mobileNumber: true,
      isDefault: true,
    },
  });

  res.status(200).json({
    status: 'success',
    message: 'Shipping address updated',
    data: {
      shippingAddress: mapIdsDeep(updated),
    },
  });
});

exports.getShippingAddressById = catchAsync(async (req, res, next) => {
  const customerExists = await prisma.customer.findFirst({
    where: { id: req.params.id, active: { not: false } },
    select: { id: true },
  });

  if (!customerExists) {
    return res.status(404).json({
      status: 'fail',
      message: 'Customer not found',
    });
  }

  const address = await prisma.shippingAddress.findFirst({
    where: { id: req.params.addressId, customerId: req.params.id },
    select: {
      id: true,
      street: true,
      city: true,
      mobileNumber: true,
      isDefault: true,
    },
  });

  if (!address) {
    return res.status(404).json({
      status: 'fail',
      message: 'Shipping address not found',
    });
  }

  res.status(200).json({
    status: 'success',
    data: {
      shippingAddress: mapIdsDeep(address),
    },
  });
});
