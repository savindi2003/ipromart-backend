const fs = require('fs');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const Product = require('../../models/productModel');
const Customer = require('../../models/customerModel');
const Order = require('../../models/orderModel');
const Category = require('../../models/categoryModel');

dotenv.config({ path: './config.env' });

const product = JSON.parse(
  fs.readFileSync(`${__dirname}/products.json`, 'utf-8'),
);

const categories = JSON.parse(
  fs.readFileSync(`${__dirname}/categories.json`, 'utf-8'),
);
const customers = JSON.parse(
  fs.readFileSync(`${__dirname}/customers.json`, 'utf-8'),
);
const orders = JSON.parse(fs.readFileSync(`${__dirname}/orders.json`, 'utf-8'));

const importData = async () => {
  try {
    product.forEach((p) => {
      p.finalPrice = p.price - (p.priceDiscount || 0);
    });
    // for (const order of orders) {
    //   const doc = new Order(order);
    //   await doc.save(); // this triggers `pre('save')`
    // }

    // const ordersWithTotal = orders.map((order) => ({
    //   ...order,
    //   totalAmount:
    //     order.orderItems.reduce(
    //       (sum, item) => sum + item.quantity * item.priceAtPurchase,
    //       0,
    //     ) + (order.shippingFee || 0),
    // }));

    // await Order.insertMany(ordersWithTotal, { ordered: false });

    await Product.create(product);
    // await Customer.create(customers, { validateBeforeSave: false });
    //   await Order.create(orders);

    // await Category.create(categories);
    console.log('Data successfully loaded!');
  } catch (err) {
    console.log(err);
  }
  process.exit();
};

const deleteData = async () => {
  try {
    await Product.deleteMany();
    // await Customer.deleteMany();
    // await Order.deleteMany();
    // await Category.deleteMany();
    console.log('Data successfully deleted!');
  } catch (err) {
    console.log(err);
  }
  process.exit();
};
const DB = process.env.DATABASE.replace(
  '<PASSWORD>',
  process.env.DATABASE_PASSWORD,
);

mongoose.connect(DB).then(() => console.log('DB connection successful!'));

if (process.argv[2] === '--import') importData();
else if (process.argv[2] === '--delete') deleteData();
