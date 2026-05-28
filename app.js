const path = require('path');
const cors = require('cors');
const express = require('express');
const cookieParser = require('cookie-parser');
const productRouter = require('./routes/productRoutes');
const categoryRouter = require('./routes/categoryRoutes');
const subcategoryRouter = require('./routes/subcategoryRoutes');
const customerRouter = require('./routes/customerRoutes');
const employeeRouter = require('./routes/employeeRoutes');
const heroSlideRouter = require('./routes/heroSlideRoutes');
const cartRouter = require('./routes/cartRoutes');
const repairRequestRouter = require('./routes/repairRequestRoutes');
const repairJobRouter = require('./routes/repairJobRoutes');
const orderRouter = require('./routes/orderRoutes');
const payhereRouter = require('./routes/payhereRoutes');
const settingRouter = require('./routes/settingRoutes');
const globalErrorHandler = require('./controllers/errorController');
const couponRouter = require('./routes/couponRoutes');
const adminRouter = require('./routes/adminRoutes');
const couponLinkRoutes = require('./routes/couponLinkRoutes');
const promoRoutes = require('./routes/promoRoutes');
const pointsRouter = require('./routes/pointsRoutes');

// const mongoose = require('mongoose');
// mongoose.set('debug', true);
//const AppError = require('./utils/appError');

const app = express();
const allowedOrigins = [
  'http://localhost:3000',
  'https://i-pro-mart.vercel.app',
];
app.use(
  cors({
    origin: function (origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
  }),
);
// app.use(express.urlencoded({ extended: true }));
app.set('view engine', 'pug');
app.set('views', path.join(__dirname, 'views'));
app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());
// app.use('/api/v1/payhere/notify', express.urlencoded({ extended: true }));
app.use(express.urlencoded({ extended: true }));

//Note: Routes
app.use('/api/v1/products', productRouter);
app.use('/api/v1/categories', categoryRouter);
app.use('/api/v1/subcategories', subcategoryRouter);
app.use('/api/v1/customers', customerRouter);
app.use('/api/v1/employees', employeeRouter);
app.use('/api/v1/carts', cartRouter);
app.use('/api/v1/orders', orderRouter);
app.use('/api/v1/repair-requests', repairRequestRouter);
app.use('/api/v1/repair-jobs', repairJobRouter);
app.use('/api/v1/hero-slides', heroSlideRouter);
app.use('/api/v1/payhere', payhereRouter);
app.use('/api/v1/setting', settingRouter);
app.use('/api/v1/coupons', couponRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/coupon-links', couponLinkRoutes);
app.use('/api/v1', promoRoutes);
app.use('/api/v1/points', pointsRouter);
app.use(globalErrorHandler);

module.exports = app;
