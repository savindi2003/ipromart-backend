const prisma = require('../utils/prismaClient');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');
const PrismaAPIFeatures = require('../utils/prismaApiFeatures');
const Email = require('../utils/email');

const SL_MOBILE_REGEX = /^07[0,1,2,5-8][0-9]{7}$/;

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

const shapeRepairJob = (doc) => {
  if (!doc) return doc;
  const o = mapIdsDeep(doc);

  // Prisma relation names -> mongoose-like
  if (o.Request) {
    o.request = o.Request;
    delete o.Request;
  }
  if (o.Customer) {
    o.customer = o.Customer;
    delete o.Customer;
  }

  return o;
};

exports.getAllRepairJobs = catchAsync(async (req, res) => {
  const features = new PrismaAPIFeatures(req.query, {
    defaultWhere: {},
    defaultOrderBy: [{ createdAt: 'desc' }],
    containsFields: [], // keep mongoose-like equality unless you used regex in UI
  })
    .filter()
    .sort()
    .paginate();

  const total = await prisma.repairJob.count({ where: features.args.where });

  const docs = await prisma.repairJob.findMany({
    ...features.args,
    include: {
      Request: {
        select: {
          id: true,
          brand: true,
          model: true,
          device: true,
          photos: true,
          problemDescription: true,
        },
      },
    },
  });

  res.status(200).json({
    status: 'success',
    total,
    results: docs.length,
    data: {
      data: docs.map(shapeRepairJob),
    },
  });
});

exports.getRepairJobsByCustomerId = catchAsync(async (req, res) => {
  const customerId = req.user._id || req.user.id;

  const features = new PrismaAPIFeatures(req.query, {
    defaultWhere: { customer: customerId },
    defaultOrderBy: [{ createdAt: 'desc' }],
    containsFields: [],
  })
    .filter()
    .sort()
    .paginate();

  const total = await prisma.repairJob.count({ where: features.args.where });

  const docs = await prisma.repairJob.findMany({
    ...features.args,
    include: {
      Request: {
        select: {
          id: true,
          brand: true,
          model: true,
          device: true,
          photos: true,
          problemDescription: true,
        },
      },
    },
  });

  res.status(200).json({
    status: 'success',
    total,
    results: docs.length,
    data: { data: docs.map(shapeRepairJob) },
  });
});

exports.getMyRepairJobById = catchAsync(async (req, res, next) => {
  const doc = await prisma.repairJob.findUnique({
    where: { id: req.params.id },
    include: {
      Request: {
        select: {
          id: true,
          brand: true,
          model: true,
          device: true,
          photos: true,
          problemDescription: true,
        },
      },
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
    data: { data: shapeRepairJob(doc) },
  });
});

exports.getRepairJobById = catchAsync(async (req, res, next) => {
  const doc = await prisma.repairJob.findUnique({
    where: { id: req.params.id },
    include: {
      Request: {
        select: {
          id: true,
          brand: true,
          model: true,
          device: true,
          serialNumber: true,
          problemDescription: true,
        },
      },
      Customer: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
    },
  });

  if (!doc) return next(new AppError('No document found with that ID', 404));

  res.status(200).json({
    status: 'success',
    data: { data: shapeRepairJob(doc) },
  });
});

exports.deleteRepairJob = catchAsync(async (req, res, next) => {
  const { id } = req.params;

  try {
    // mongoose post hook: deleting job deletes its RepairRequest
    const job = await prisma.repairJob.findUnique({
      where: { id },
      select: { request: true },
    });

    if (!job) return next(new AppError('No document found with that ID', 404));

    await prisma.$transaction(async (tx) => {
      await tx.repairJob.delete({ where: { id } });
      // delete request like mongoose hook
      await tx.repairRequest.delete({ where: { id: job.request } });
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

const sanitizeShippingAddress = (addr) => {
  if (!addr) return null;

  const { street } = addr;
  const { city } = addr;
  const { mobileNumber } = addr;

  // ✅ mimic mongoose required validators (create + update when provided)
  if (!street || !city || !mobileNumber) {
    throw new AppError('Street, city, and mobile number are required', 400);
  }
  if (!SL_MOBILE_REGEX.test(mobileNumber)) {
    throw new AppError(
      `${mobileNumber} is not a valid Sri Lankan mobile number`,
      400,
    );
  }

  //  mimic mongoose nested schema: only keep these 3 keys
  return { street, city, mobileNumber };
};

exports.createRepairJob = catchAsync(async (req, res, next) => {
  try {
    //  strip fields that are NOT in Prisma schema (mongoose ignored them)
    const {
      shippingIncluded, // ignore
      shippingAddress,
      amount,
      shippingFee,
      paidAmount,
      completedAt,
      ...rest
    } = req.body;

    const data = {
      ...rest,

      // Prisma expects numbers (mongoose would cast strings)
      amount: Number(amount),
      shippingFee: shippingFee !== undefined ? Number(shippingFee) : undefined,
      paidAmount: paidAmount !== undefined ? Number(paidAmount) : undefined,

      // Prisma expects Date for DateTime
      completedAt: completedAt ? new Date(completedAt) : undefined,

      // mimic mongoose nested schema
      shippingAddress: sanitizeShippingAddress(shippingAddress),
    };

    const job = await prisma.repairJob.create({ data });

    // Email logic stays same (your existing code below can remain)
    const [customer, request] = await Promise.all([
      prisma.customer.findUnique({
        where: { id: job.customer },
        select: { id: true, firstName: true, lastName: true, email: true },
      }),
      prisma.repairRequest.findUnique({
        where: { id: job.request },
        select: {
          id: true,
          device: true,
          brand: true,
          model: true,
          serialNumber: true,
          problemDescription: true,
        },
      }),
    ]);

    if (customer) {
      const payload = {
        jobId: String(job.id),
        createdAt: job.createdAt,
        device: request?.device,
        brand: request?.brand,
        model: request?.model,
        serialNumber: request?.serialNumber,
        problemDescription: request?.problemDescription,
        amount: job.amount,
        shippingFee: job.shippingFee || 0,
        totalAmount: Number(job.amount) + Number(job.shippingFee || 0),
        viewLink: `${process.env.BASE_URL}repairs/${job.id}`,
      };

      new Email(customer, payload).sendRepairJob().catch((err) => {
        console.error('[EMAIL] RepairJobCreated failed:', err);
      });
    }

    res.status(201).json({
      status: 'success',
      data: { doc: job },
    });
  } catch (err) {
    next(err);
  }
});

exports.updateRepairJob = catchAsync(async (req, res, next) => {
  try {
    const {
      shippingIncluded, // ignore
      shippingAddress,
      amount,
      shippingFee,
      paidAmount,
      completedAt,
      ...rest
    } = req.body;

    const data = {
      ...rest,
      ...(amount !== undefined ? { amount: Number(amount) } : {}),
      ...(shippingFee !== undefined
        ? { shippingFee: Number(shippingFee) }
        : {}),
      ...(paidAmount !== undefined ? { paidAmount: Number(paidAmount) } : {}),
      ...(completedAt !== undefined
        ? { completedAt: completedAt ? new Date(completedAt) : null }
        : {}),
      ...(shippingAddress !== undefined
        ? { shippingAddress: sanitizeShippingAddress(shippingAddress) }
        : {}),
    };

    const doc = await prisma.repairJob.update({
      where: { id: req.params.id },
      data,
    });

    res.status(200).json({
      status: 'success',
      data: { data: doc },
    });
  } catch (err) {
    if (err.code === 'P2025') {
      return next(new AppError('No document found with that ID', 404));
    }
    return next(err);
  }
});
