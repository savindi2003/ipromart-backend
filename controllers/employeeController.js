const bcrypt = require('bcryptjs');
const prisma = require('../utils/prismaClient');
const catchAsync = require('../utils/catchAsync');
const PrismaAPIFeatures = require('../utils/prismaApiFeatures');
const AppError = require('../utils/appError');
const {
  uploadUserPhoto,
  processUserPhoto,
} = require('../utils/uploadUserPhoto');

const SL_MOBILE_REGEX = /^07[0,1,2,5-8][0-9]{7}$/;

const filterObj = (obj, ...allowedFields) => {
  const newObj = {};
  Object.keys(obj).forEach((el) => {
    if (allowedFields.includes(el)) newObj[el] = obj[el];
  });
  return newObj;
};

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

const employeePublicSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  role: true,
  photo: true,
  mobileNumber: true,
  passwordChangedAt: true,
  passwordResetToken: true,
  passwordResetExpires: true,
};

exports.createEmployee = catchAsync(async (req, res, next) => {
  const data = { ...req.body };

  if (data.mobileNumber && !SL_MOBILE_REGEX.test(data.mobileNumber)) {
    return next(
      new AppError(
        `${data.mobileNumber} is not a valid Sri Lankan mobile number`,
        400,
      ),
    );
  }

  if (data.password) {
    if (String(data.password).length < 8) {
      return next(new AppError('Password must be at least 8 characters', 400));
    }
    data.password = await bcrypt.hash(data.password, 12);
  }

  const doc = await prisma.employee.create({
    data,
    select: employeePublicSelect,
  });

  res.status(201).json({
    status: 'success',
    data: { data: mapIdsDeep(doc) },
  });
});

exports.getMe = (req, res, next) => {
  req.params.id = req.user.id;
  next();
};

exports.getEmployee = catchAsync(async (req, res, next) => {
  const doc = await prisma.employee.findUnique({
    where: { id: req.params.id },
    select: employeePublicSelect,
  });

  if (!doc) return next(new AppError('No document found with that ID', 404));

  res.status(200).json({
    status: 'success',
    data: { data: mapIdsDeep(doc) },
  });
});

exports.getAllEmployees = catchAsync(async (req, res) => {
  const features = new PrismaAPIFeatures(req.query, {
    containsFields: ['firstName', 'lastName', 'email'],
    defaultOrderBy: [{ id: 'desc' }],
    defaultWhere: {},
    allowSelectFields: [
      'id',
      'firstName',
      'lastName',
      'email',
      'role',
      'photo',
      'mobileNumber',
      'passwordChangedAt',
      'passwordResetToken',
      'passwordResetExpires',
    ],
  })
    .filter()
    .sort()
    .limitFields()
    .paginate();

  // Ensure id always included (for _id mapping)
  if (features.args.select) features.args.select.id = true;

  const total = await prisma.employee.count({ where: features.args.where });

  const doc = await prisma.employee.findMany({
    ...features.args,
    // never return password
    select: features.args.select || employeePublicSelect,
  });

  res.status(200).json({
    status: 'success',
    total,
    results: doc.length,
    data: { data: mapIdsDeep(doc) },
  });
});

exports.deleteEmployee = catchAsync(async (req, res, next) => {
  try {
    await prisma.employee.delete({ where: { id: req.params.id } });

    res.status(204).json({
      status: 'success',
      data: null,
    });
  } catch (err) {
    if (err.code === 'P2025') {
      return next(new AppError('No document found with that ID', 404));
    }
    return next(err);
  }
});

exports.updateEmployee = catchAsync(async (req, res, next) => {
  const data = { ...req.body };

  // keep same behavior: update route is NOT for password updates
  if (data.password !== undefined) delete data.password;

  if (data.mobileNumber && !SL_MOBILE_REGEX.test(data.mobileNumber)) {
    return next(
      new AppError(
        `${data.mobileNumber} is not a valid Sri Lankan mobile number`,
        400,
      ),
    );
  }

  try {
    const doc = await prisma.employee.update({
      where: { id: req.params.id },
      data,
      select: employeePublicSelect,
    });

    res.status(200).json({
      status: 'success',
      data: { data: mapIdsDeep(doc) },
    });
  } catch (err) {
    if (err.code === 'P2025') {
      return next(new AppError('No document found with that ID', 404));
    }
    return next(err);
  }
});

exports.uploadEmployeePhoto = uploadUserPhoto;
exports.processEmployeePhoto = processUserPhoto('employee');

exports.updateMe = catchAsync(async (req, res, next) => {
  const filteredBody = filterObj(req.body, 'photo', 'firstName', 'lastName');

  const doc = await prisma.employee.update({
    where: { id: req.user.id },
    data: filteredBody,
    select: employeePublicSelect,
  });

  res.status(200).json({
    status: 'success',
    message: 'Employee data successfully updated',
    data: {
      employee: mapIdsDeep(doc),
    },
  });
});
