const express = require('express');
const router = express.Router();
const masterDataController = require('../../../controllers/master-data-controller');
const cacheService = require('../../../services/cache-service');
const { publicReadCache } = require('../../../middleware/public-read-cache');

const MASTER_TTL = 300;
const cacheKey = (suffix) => `${cacheService.prefixes.MASTER_DATA}${suffix}`;

// GET /api/master-data - All master data in one response
router.get('/', publicReadCache({ keyFromReq: () => cacheKey('all'), ttl: MASTER_TTL }), masterDataController.getMasterData);

// Individual endpoints for granular API access
router.get('/fees', publicReadCache({ keyFromReq: () => cacheKey('fees'), ttl: MASTER_TTL }), masterDataController.getFees);
router.get('/cultivation-methods', publicReadCache({ keyFromReq: () => cacheKey('cultivation-methods'), ttl: MASTER_TTL }), masterDataController.getCultivationMethods);
router.get('/purposes', publicReadCache({ keyFromReq: () => cacheKey('purposes'), ttl: MASTER_TTL }), masterDataController.getPurposes);
router.get('/qr-pricing', publicReadCache({ keyFromReq: () => cacheKey('qr-pricing'), ttl: MASTER_TTL }), masterDataController.getQrPricing);

// Location data (Province/District cascading dropdowns)
router.get('/locations', publicReadCache({ keyFromReq: () => cacheKey('locations'), ttl: MASTER_TTL }), masterDataController.getLocations);
router.get('/locations/districts/:provinceId', publicReadCache({
    keyFromReq: (req) => cacheKey(`districts:${req.params.provinceId}`),
    ttl: MASTER_TTL,
}), masterDataController.getDistricts);
router.get('/locations/sub-districts/:districtId', publicReadCache({
    keyFromReq: (req) => cacheKey(`sub-districts:${req.params.districtId}`),
    ttl: MASTER_TTL,
}), masterDataController.getSubDistricts);

module.exports = router;
