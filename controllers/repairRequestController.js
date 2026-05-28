const prisma = require('../utils/prismaClient');
const AppError = require('../utils/appError');
const catchAsync = require('../utils/catchAsync');
const PrismaAPIFeatures = require('../utils/prismaApiFeatures');

// keep Date values (fixes createdAt becoming {})
const mapIdsDeep = (value) => {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value;
  if (typeof value === 'bigint') return value.toString();

  if (Array.isArray(value)) return value.map(mapIdsDeep);

  if (typeof value === 'object') {
    const out = {};
    for (const [key, v] of Object.entries(value)) {
      if (key === 'id') out._id = mapIdsDeep(v);
      else out[key] = mapIdsDeep(v);
    }
    return out;
  }

  return value;
};

const shapeRepairRequest = (doc) => {
  if (!doc) return doc;
  const o = mapIdsDeep(doc);
  if (o.Customer) {
    o.customer = o.Customer;
    delete o.Customer;
  }
  return o;
};

exports.createRepairRequest = catchAsync(async (req, res, next) => {
  const customerId = req.user._id || req.user.id;
  const { brand, model, device, problemDescription, serialNumber, photos } =
    req.body;

  // Validate inputs (same controller logic)
  if (!brand || !model || !device || !problemDescription) {
    return next(
      new AppError(
        'brand, model, device, problemDescription are required',
        400,
      ),
    );
  }

  // photos from multer middleware can be string or array
  // eslint-disable-next-line no-nested-ternary
  const photosArr = Array.isArray(photos) ? photos : photos ? [photos] : [];

  const repairing = await prisma.repairRequest.create({
    data: {
      customer: customerId,
      brand,
      model,
      device,
      serialNumber,
      problemDescription,
      photos: photosArr,
    },
  });

  res.status(200).json({
    status: 'success',
    message: 'Repairing created successfully',
    data: shapeRepairRequest(repairing),
  });
});

exports.getAllRepairRequest = catchAsync(async (req, res) => {
  const features = new PrismaAPIFeatures(req.query, {
    defaultWhere: {},
    // RepairRequest doesn't have createdAt in your Prisma model → use updatedAt
    defaultOrderBy: [{ updatedAt: 'desc' }],
    containsFields: [], // keep mongoose-like equality (no "contains" changes)
  })
    .filter()
    .sort()
    .paginate();

  const total = await prisma.repairRequest.count({
    where: features.args.where,
  });

  const docs = await prisma.repairRequest.findMany({
    ...features.args,
  });

  res.status(200).json({
    status: 'success',
    total,
    results: docs.length,
    data: {
      data: docs.map(shapeRepairRequest),
    },
  });
});

exports.getRepairRequest = catchAsync(async (req, res, next) => {
  const doc = await prisma.repairRequest.findUnique({
    where: { id: req.params.id },
    include: {
      Customer: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          shippingAddresses: true,
        },
      },
    },
  });

  if (!doc) return next(new AppError('No document found with that ID', 404));

  res.status(200).json({
    status: 'success',
    data: { data: shapeRepairRequest(doc) },
  });
});

exports.deleteRepairRequest = catchAsync(async (req, res, next) => {
  const { id } = req.params;

  try {
    // mongoose post hook: delete related RepairJob when request is deleted
    await prisma.$transaction(async (tx) => {
      await tx.repairJob.deleteMany({ where: { request: id } });
      await tx.repairRequest.delete({ where: { id } });
    });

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
