const AppError = require('../utils/appError');
const catchAsync = require('../utils/catchAsync');
const factory = require('./handlerFactory');
const prisma = require('../utils/prismaClient');

exports.createCategory = factory.createOnePrisma(prisma.category);
exports.getAllCategories = factory.getAllPrisma(prisma.category);
exports.getCategory = factory.getOnePrisma(prisma.category, {
  select: {
    id: true,
    name: true,
    Subcategories: { select: { id: true, name: true } },
  },
  mapIds: true,
});
exports.deleteCategory = factory.deleteOnePrisma(prisma.category);
exports.updateCategory = factory.updateOnePrisma(prisma.category, {
  pushFields: ['subcategories'],
});

exports.inUseByCategory = catchAsync(async (req, res, next) => {
  const { id } = req.params;

  const inUse = await prisma.category.findFirst({
    where: { categoryId: id },
    select: { id: true },
  });
  if (inUse) {
    return next(
      new AppError('Cannot delete: category is used by products', 400),
    );
  }
  next();
});
