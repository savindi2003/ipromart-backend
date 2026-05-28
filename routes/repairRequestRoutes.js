const express = require('express');
const {
  protect: customerProtect,
} = require('../controllers/authCustomerController');
const {
  createRepairRequest,
  getAllRepairRequest,
  getRepairRequest,
  deleteRepairRequest,
} = require('../controllers/repairRequestController');
const {
  uploadRepairPhotos,
  processRepairPhotos,
} = require('../utils/uploadRepairingPhotos');
const {
  protect: employeeProtect,
} = require('../controllers/authEmployeeController');

const router = express.Router();

// router.use();
router
  .route('/')
  .get(employeeProtect, getAllRepairRequest)
  .post(
    customerProtect,
    uploadRepairPhotos,
    processRepairPhotos,
    createRepairRequest,
  );
// router.route('/my-cart/:productId').delete(removeFromCart);

router
  .route(`/id/:id`)
  .get(employeeProtect, getRepairRequest)
  .delete(employeeProtect, deleteRepairRequest);

module.exports = router;
