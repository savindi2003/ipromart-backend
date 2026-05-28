require('dotenv').config();
const bcrypt = require('bcryptjs');
const prisma = require('../utils/prismaClient'); // adjust path if yours is different

async function main() {
  const email = 'hiruna@gmail.com';
  const password = '11111111'; // change this

  const hashed = await bcrypt.hash(password, 12);

  const admin = await prisma.employee.upsert({
    where: { email },
    update: {
      role: 'admin',
    },
    create: {
      firstName: 'Super',
      lastName: 'Admin',
      email,
      role: 'admin',
      mobileNumber: '0771234567',
      password: hashed,
      photo: 'default-user.png',
    },
    select: { id: true, email: true, role: true },
  });

  console.log('✅ Admin ready:', admin);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
