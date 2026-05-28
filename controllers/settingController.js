const prisma = require('../utils/prismaClient');
const factory = require('./handlerFactory');

exports.createSetting = factory.createOnePrisma(prisma.setting);

exports.getSetting = factory.getOnePrisma(prisma.setting);

exports.updateSetting = factory.updateOnePrisma(prisma.setting);
