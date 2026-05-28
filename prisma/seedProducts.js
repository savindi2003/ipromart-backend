require('dotenv').config();
const slugify = require('slugify');
const prisma = require('../utils/prismaClient');

const IMAGE_COVER =
  'https://res.cloudinary.com/dgmayiuly/image/upload/v1749654569/neurotech/products/product_cover_images/d9ems3oah75dbdnay9y7.webp';
const SAMPLE_IMAGES = [
  'https://res.cloudinary.com/dgmayiuly/image/upload/v1749654569/neurotech/products/product_cover_images/sample1.webp',
  'https://res.cloudinary.com/dgmayiuly/image/upload/v1749654569/neurotech/products/product_cover_images/sample2.webp',
];

const CATEGORY_SEEDS = [
  {
    name: 'Mobile Phones',
    subcategories: ['Android Phones', 'Feature Phones'],
  },
  {
    name: 'Laptops',
    subcategories: ['Gaming Laptops', 'Ultrabooks'],
  },
  {
    name: 'Televisions',
    subcategories: ['Smart TVs'],
  },
  {
    name: 'Home Appliances',
    subcategories: ['Washing Machines', 'Refrigerators', 'Rice Cookers'],
  },
  {
    name: 'Audio',
    subcategories: ['Bluetooth Speakers', 'Headphones'],
  },
  {
    name: 'Networking',
    subcategories: ['Routers'],
  },
  {
    name: 'Security',
    subcategories: ['CCTV Cameras'],
  },
  {
    name: 'Accessories',
    subcategories: ['Power Banks', 'Chargers'],
  },
  {
    name: 'Gaming',
    subcategories: ['Consoles', 'Controllers'],
  },
];

const PRODUCT_SEEDS = [
  {
    name: 'Samsung Galaxy A15 4G 6/128',
    category: 'Mobile Phones',
    subcategory: 'Android Phones',
    price: 52900,
    priceDiscount: 2000,
    warranty: 12,
    availability: 18,
    description: '6.5-inch AMOLED display with 50MP triple camera.',
    features: ['Super AMOLED display', 'Fast charging', 'Dual SIM'],
  },
  {
    name: 'Xiaomi Redmi Note 13 8/256',
    category: 'Mobile Phones',
    subcategory: 'Android Phones',
    price: 64900,
    priceDiscount: 3000,
    warranty: 12,
    availability: 15,
    description: '120Hz AMOLED display with 108MP main camera.',
    features: ['120Hz AMOLED', '108MP camera', '5000mAh battery'],
  },
  {
    name: 'OPPO A58 6/128',
    category: 'Mobile Phones',
    subcategory: 'Android Phones',
    price: 59900,
    priceDiscount: 2500,
    warranty: 12,
    availability: 12,
    description: 'Premium design with 50MP AI dual camera.',
    features: ['50MP AI camera', 'Fast charging', 'Dual speakers'],
  },
  {
    name: 'Nokia 105 4G',
    category: 'Mobile Phones',
    subcategory: 'Feature Phones',
    price: 9900,
    priceDiscount: 0,
    warranty: 12,
    availability: 30,
    description: 'Simple and durable 4G feature phone with long battery life.',
    features: ['4G VoLTE', 'FM radio', 'Long battery'],
  },
  {
    name: 'HP 15s Core i5 12th Gen 8/512',
    category: 'Laptops',
    subcategory: 'Ultrabooks',
    price: 214900,
    priceDiscount: 10000,
    warranty: 12,
    availability: 6,
    description: 'Lightweight laptop for everyday productivity.',
    features: ['Intel Core i5', '512GB SSD', 'FHD display'],
  },
  {
    name: 'ASUS TUF Gaming F15 i7 16/512 RTX 3050',
    category: 'Laptops',
    subcategory: 'Gaming Laptops',
    price: 329000,
    priceDiscount: 15000,
    warranty: 24,
    availability: 5,
    description: 'Rugged gaming laptop with dedicated RTX graphics.',
    features: ['RTX 3050 GPU', '144Hz display', 'Military-grade build'],
  },
  {
    name: 'Lenovo IdeaPad Slim 3 i3 8/256',
    category: 'Laptops',
    subcategory: 'Ultrabooks',
    price: 169900,
    priceDiscount: 8000,
    warranty: 12,
    availability: 10,
    description: 'Everyday laptop with fast SSD and compact design.',
    features: ['Intel Core i3', '256GB SSD', 'Anti-glare display'],
  },
  {
    name: 'Samsung 43-inch Crystal UHD Smart TV',
    category: 'Televisions',
    subcategory: 'Smart TVs',
    price: 159900,
    priceDiscount: 7000,
    warranty: 24,
    availability: 7,
    description: '4K UHD smart TV with vibrant colors.',
    features: ['4K UHD', 'Smart Hub', 'HDR10+'],
  },
  {
    name: 'TCL 50-inch 4K Google TV',
    category: 'Televisions',
    subcategory: 'Smart TVs',
    price: 189900,
    priceDiscount: 10000,
    warranty: 24,
    availability: 6,
    description: 'Large screen 4K TV with Google TV features.',
    features: ['Google TV', 'Dolby Audio', '4K HDR'],
  },
  {
    name: 'Abans 6.5kg Top Load Washing Machine',
    category: 'Home Appliances',
    subcategory: 'Washing Machines',
    price: 74900,
    priceDiscount: 5000,
    warranty: 12,
    availability: 9,
    description: 'Compact top-load washer for small families.',
    features: ['Low water use', 'Quick wash', 'Durable drum'],
  },
  {
    name: 'Samsung 253L Double Door Refrigerator',
    category: 'Home Appliances',
    subcategory: 'Refrigerators',
    price: 189000,
    priceDiscount: 8000,
    warranty: 24,
    availability: 4,
    description: 'Energy-efficient fridge with spacious storage.',
    features: ['Digital inverter', 'Frost free', 'Deodorizer'],
  },
  {
    name: 'Singer 1.0L Rice Cooker',
    category: 'Home Appliances',
    subcategory: 'Rice Cookers',
    price: 12500,
    priceDiscount: 500,
    warranty: 12,
    availability: 20,
    description: 'Compact rice cooker ideal for small households.',
    features: ['Keep warm', 'Non-stick inner pot', 'Easy clean'],
  },
  {
    name: 'Sony WH-CH520 Wireless Headphones',
    category: 'Audio',
    subcategory: 'Headphones',
    price: 18900,
    priceDiscount: 1000,
    warranty: 12,
    availability: 16,
    description: 'Lightweight wireless headphones with long battery life.',
    features: ['Bluetooth 5.2', '50-hour battery', 'Fast charge'],
  },
  {
    name: 'JBL Go 3 Bluetooth Speaker',
    category: 'Audio',
    subcategory: 'Bluetooth Speakers',
    price: 14900,
    priceDiscount: 900,
    warranty: 12,
    availability: 22,
    description: 'Compact waterproof speaker with punchy sound.',
    features: ['IP67 waterproof', 'Portable design', 'Bluetooth 5.1'],
  },
  {
    name: 'TP-Link Archer C6 AC1200 Router',
    category: 'Networking',
    subcategory: 'Routers',
    price: 12900,
    priceDiscount: 700,
    warranty: 24,
    availability: 18,
    description: 'Dual-band Wi-Fi router for stable home coverage.',
    features: ['Dual-band Wi-Fi', 'MU-MIMO', 'Gigabit ports'],
  },
  {
    name: 'Hikvision 2MP Outdoor CCTV Camera',
    category: 'Security',
    subcategory: 'CCTV Cameras',
    price: 6500,
    priceDiscount: 0,
    warranty: 12,
    availability: 25,
    description: 'Weatherproof security camera with night vision.',
    features: ['1080p video', 'IR night vision', 'Weatherproof'],
  },
  {
    name: 'Xiaomi 20000mAh Power Bank',
    category: 'Accessories',
    subcategory: 'Power Banks',
    price: 8900,
    priceDiscount: 400,
    warranty: 12,
    availability: 30,
    description: 'High-capacity power bank with dual USB output.',
    features: ['20000mAh capacity', 'Fast charging', 'Dual USB'],
  },
  {
    name: 'Anker 20W USB-C Charger',
    category: 'Accessories',
    subcategory: 'Chargers',
    price: 5500,
    priceDiscount: 300,
    warranty: 12,
    availability: 40,
    description: 'Compact fast charger for phones and tablets.',
    features: ['20W PD', 'Compact design', 'Safe charging'],
  },
  {
    name: 'Sony PlayStation 5 Slim Console',
    category: 'Gaming',
    subcategory: 'Consoles',
    price: 219900,
    priceDiscount: 10000,
    warranty: 12,
    availability: 5,
    description: 'Next-gen console with fast loading and 4K gaming.',
    features: ['Ultra-high speed SSD', '4K support', 'Ray tracing'],
  },
  {
    name: 'DualSense Wireless Controller',
    category: 'Gaming',
    subcategory: 'Controllers',
    price: 23900,
    priceDiscount: 1000,
    warranty: 12,
    availability: 20,
    description: 'Haptic feedback and adaptive triggers controller.',
    features: ['Haptic feedback', 'Adaptive triggers', 'USB-C charge'],
  },
];

async function ensureCategory(name) {
  const existing = await prisma.category.findFirst({
    where: { name },
    select: { id: true, subcategories: true },
  });
  if (existing) return existing;
  return prisma.category.create({
    data: { name, subcategories: [] },
    select: { id: true, subcategories: true },
  });
}

async function ensureSubcategory(name, categoryId) {
  const existing = await prisma.subcategory.findFirst({
    where: { name, category: categoryId },
    select: { id: true },
  });
  if (existing) return existing;
  return prisma.subcategory.create({
    data: { name, category: categoryId },
    select: { id: true },
  });
}

async function main() {
  const categoryMap = new Map();

  for (const c of CATEGORY_SEEDS) {
    const category = await ensureCategory(c.name);
    const subIds = [];
    const subMap = new Map();

    for (const subName of c.subcategories) {
      const sub = await ensureSubcategory(subName, category.id);
      subIds.push(sub.id);
      subMap.set(subName, sub.id);
    }

    const nextSubIds = Array.from(
      new Set([...(category.subcategories || []), ...subIds]),
    );

    if (nextSubIds.length !== (category.subcategories || []).length) {
      await prisma.category.update({
        where: { id: category.id },
        data: { subcategories: { set: nextSubIds } },
      });
    }

    categoryMap.set(c.name, {
      id: category.id,
      subMap,
    });
  }

  for (const p of PRODUCT_SEEDS) {
    const category = categoryMap.get(p.category);
    if (!category) throw new Error(`Missing category: ${p.category}`);

    const subId = category.subMap.get(p.subcategory);
    if (!subId) throw new Error(`Missing subcategory: ${p.subcategory}`);

    const price = Number(p.price);
    const priceDiscount = Number(p.priceDiscount || 0);
    const finalPrice = Math.max(0, price - priceDiscount);

    const slug = slugify(p.name, { lower: true });

    await prisma.product.upsert({
      where: { name: p.name },
      update: {
        slug,
        isUsed: false,
        price,
        priceDiscount,
        finalPrice,
        description: p.description,
        imageCover: IMAGE_COVER,
        images: SAMPLE_IMAGES,
        category: category.id,
        subcategory: subId,
        warranty: p.warranty,
        features: p.features,
        availability: p.availability,
      },
      create: {
        name: p.name,
        slug,
        isUsed: false,
        price,
        priceDiscount,
        finalPrice,
        description: p.description,
        imageCover: IMAGE_COVER,
        images: SAMPLE_IMAGES,
        category: category.id,
        subcategory: subId,
        warranty: p.warranty,
        features: p.features,
        availability: p.availability,
      },
    });
  }

  console.log('✅ Seeded categories, subcategories, and products');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
