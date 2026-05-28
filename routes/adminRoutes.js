const express = require('express');

const {
  protect: employeeProtect,
  restrictTo,
} = require('../controllers/authEmployeeController');

const { getAdminDashboard } = require('../controllers/dashboardController');

const router = express.Router();

// All admin routes require an authenticated employee (admin / employee)
router.use(employeeProtect);

router.get('/dashboard', restrictTo('admin', 'employee'), getAdminDashboard);

module.exports = router;
