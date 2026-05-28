const factory = require('./handlerFactory');
const prisma = require('../utils/prismaClient');

exports.createSubcategory = factory.createOnePrisma(prisma.subcategory);
exports.getAllSubcategories = factory.getAllPrisma(prisma.subcategory);
exports.getSubcategory = factory.getOnePrisma(prisma.subcategory);
exports.deleteSubcategory = factory.deleteOnePrisma(prisma.subcategory);
exports.updateSubcategory = factory.updateOnePrisma(prisma.subcategory);
