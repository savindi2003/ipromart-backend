const express = require('express');

const router = express.Router();

const {
  createSession,
  createNotify,
  createRepairSession,
  notifyRepair,
  cancelPendingOrder,
} = require('../controllers/payhereController');
const {
  protect: customerProtect,
} = require('../controllers/authCustomerController');

//
router.post('/session', customerProtect, createSession);

router.post('/cancel', customerProtect, cancelPendingOrder);
router.post('/notify', createNotify);
router.post('/repair/session', customerProtect, createRepairSession);
router.post('/repair/notify', notifyRepair);
module.exports = router;
