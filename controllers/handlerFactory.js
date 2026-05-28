const APIFeatures = require('../utils/apiFeatures');
const AppError = require('../utils/appError');
const catchAsync = require('../utils/catchAsync');
const { coerce } = require('../utils/helper');
const PrismaAPIFeatures = require('../utils/prismaApiFeatures');

const mapIdsDeep = (value) => {
  if (Array.isArray(value)) return value.map(mapIdsDeep);
  if (value && typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach((key) => {
      const v = value[key];
      if (key === 'id') {
        out._id = mapIdsDeep(v);
      } else {
        out[key] = mapIdsDeep(v);
      }
    });
    return out;
  }
  return value;
};

exports.deleteOne = (Model) =>
  catchAsync(async (req, res, next) => {
    const doc = await Model.findByIdAndDelete(req.params.id);
    if (!doc) {
      return next(new AppError('No document found with that ID', 404));
    }
    res.status(204).json({
      status: 'success',
      data: null,
    });
  });

exports.updateOne = (Model) =>
  catchAsync(async (req, res, next) => {
    const doc = await Model.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!doc) {
      return next(new AppError('No document found with that ID', 404));
    }

    res.status(200).json({
      status: 'success',
      data: {
        data: doc,
      },
    });
  });

exports.createOne = (Model) =>
  catchAsync(async (req, res, next) => {
    const doc = await Model.create(req.body);
    res.status(201).json({
      status: 'success',
      data: {
        data: doc,
      },
    });
  });

exports.getOne = (Model, popOptions, filterFn) =>
  catchAsync(async (req, res, next) => {
    let query = Model.findById(req.params.id);
    if (popOptions) query = query.populate(popOptions);

    const doc = await query;

    if (!doc) {
      return next(new AppError('No document found with that ID', 404));
    }

    // Run custom access check if provided
    if (filterFn && !filterFn(doc, req)) {
      return next(
        new AppError('You do not have permission to access this document', 403),
      );
    }

    res.status(200).json({
      status: 'success',
      data: {
        data: doc,
      },
    });
  });

exports.getAll = (Model, populateOptions = null, defaultFilter = {}) =>
  catchAsync(async (req, res) => {
    let query = Model.find(defaultFilter);

    // Apply population if specified

    if (populateOptions) {
      query = query.populate(populateOptions);
    }

    const features = new APIFeatures(query, req.query)
      .filter()
      .sort()
      .limitFields()
      .paginate();

    //  .paginate();
    // const doc = await features.query.explain();
    //  Get the filtered count BEFORE pagination
    const filteredQuery = new APIFeatures(Model.find(defaultFilter), req.query)
      .filter()
      .sort()
      .limitFields();
    const total = await filteredQuery.query.countDocuments();

    // 👇 Now apply pagination after counting

    const doc = await features.query;

    res.status(200).json({
      status: 'success',
      total,
      results: doc.length,
      data: {
        data: doc,
      },
    });
  });

//prisma

exports.createOnePrisma = (prismaModel, types) =>
  catchAsync(async (req, res, next) => {
    const data = coerce({ ...req.body }, types);

    const doc = await prismaModel.create({ data });

    const { id, ...rest } = doc;

    res.status(201).json({
      status: 'success',
      data: { data: { _id: id, ...rest } },
    });
  });

exports.deleteOnePrisma = (prismaModel) =>
  catchAsync(async (req, res, next) => {
    try {
      await prismaModel.delete({
        where: { id: req.params.id },
      });

      res.status(204).json({
        status: 'success',
        data: null,
      });
    } catch (err) {
      if (err.code === 'P2025') {
        return next(new AppError('No document found with that ID', 404));
      }
      throw err;
    }
  });

exports.getOnePrisma = (prismaModel, options = {}, filterFn) =>
  catchAsync(async (req, res, next) => {
    const {
      idParam = 'id', // req.params.id
      idField = 'id', // Prisma where field
      fixedId = null, // if you want singleton
      include = undefined, // Prisma include
      select = undefined, // Prisma select
      mapIds = false, // map id -> _id recursively
    } = options;

    const idFind = fixedId ?? req.params[idParam];

    if (!idFind) {
      return next(new AppError('No ID provided', 400));
    }

    const doc = await prismaModel.findUnique({
      where: { [idField]: idFind },
      include,
      select,
    });

    if (!doc) {
      return next(new AppError('No document found with that ID', 404));
    }

    if (filterFn && !filterFn(doc, req)) {
      return next(
        new AppError('You do not have permission to access this document', 403),
      );
    }
    const mappedDoc = mapIds ? mapIdsDeep(doc) : doc;
    res.status(200).json({
      status: 'success',
      data: {
        data: mappedDoc,
      },
    });
  });

exports.updateOnePrisma = (prismaModel, options = {}) =>
  catchAsync(async (req, res, next) => {
    const {
      idParam = 'id',
      idField = 'id',
      fixedId = null,
      pushFields = [],
    } = options;

    const idUpdate = fixedId ?? req.params[idParam];

    if (!idUpdate) {
      return next(new AppError('No ID provided', 400));
    }

    try {
      const data = { ...req.body };
      // Convert array field updates to "push" (append) instead of replace
      pushFields.forEach((field) => {
        if (data[field] !== undefined) {
          data[field] = { push: data[field] };
        }
      });

      const doc = await prismaModel.update({
        where: { [idField]: idUpdate },
        data,
      });
      const { id, ...rest } = doc;
      res.status(200).json({
        status: 'success',
        data: {
          data: { _id: id, ...rest },
        },
      });
    } catch (err) {
      // Prisma "record not found" error
      if (err.code === 'P2025') {
        return next(new AppError('No document found with that ID', 404));
      }
      return next(err);
    }
  });

exports.getAllPrisma = (prismaModel, options = {}) =>
  catchAsync(async (req, res) => {
    const {
      defaultWhere = {}, // like defaultFilter in mongoose
      include = undefined, // Prisma include
      select = undefined, // Prisma select
      containsFields = ['name'],
      defaultOrderBy = [{ createdAt: 'desc' }],
      allowSelectFields = null,
    } = options;

    const features = new PrismaAPIFeatures(req.query, {
      defaultWhere,
      containsFields,
      defaultOrderBy,
      allowSelectFields,
    })
      .filter()
      .sort()
      .limitFields()
      .paginate();

    // Prisma rule: can't use both select & include
    const finalArgs = {
      ...features.args,
      ...(include ? { include, select: undefined } : {}),
      ...(select ? { select, include: undefined } : {}),
    };

    // total AFTER filters, BEFORE pagination
    const total = await prismaModel.count({ where: features.args.where });

    const doc = await prismaModel.findMany(finalArgs);

    res.status(200).json({
      status: 'success',
      total,
      results: doc.length,
      data: { data: doc.map((d) => ({ _id: d.id, ...d })) },
    });
  });
// exports.getAllCategories = (Model) =>
//   catchAsync(async (req, res, next) => {
//     const categories = await Model.distinct('ca)tegory');

//     if (!categories || categories.length === 0) {
//       return next(new AppError('No categories found', 404));
//     }

//     res.status(200).json({
//       status: 'success',
//       results: categories.length,
//       data: {
//         categories,
//       },
//     });
//   });

// exports.getOne = (Model, popOptions) =>
//   catchAsync(async (req, res, next) => {
//     let query = Model.findById(req.params.id);
//     if (popOptions) query = query.populate(popOptions);
//     const doc = await query;
//     // const tour = await Tour.findById(req.params.id).populate('reviews');
//     if (!doc) {
//       return next(new AppError('No document found with that ID', 404));
//     }
//     res.status(200).json({
//       status: 'success',
//       data: {
//         data: doc,
//       },
//     });
//   });
