'use strict';

/**
 * Phase 0 golden-contract smoke: the eight contractual prototype surfaces
 * still export their public doors. These are characterization checks, not
 * a live-database walk.
 *
 *   1 standards analyzer
 *   2 survey
 *   5 herbs coverage
 *   6 image assessment
 *   7 trace QR
 *   annex 4 dataset export — 5 published domains
 */

const fs = require('fs');
const path = require('path');

jest.mock('../../shared/logger', () => {
    const l = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...l, createLogger: jest.fn(() => l) };
});

jest.mock('../../services/prisma-database', () => ({
    prisma: new Proxy({}, {
        get: () => new Proxy({}, { get: () => jest.fn() }),
    }),
}));

const analyzer = require('../../services/standards-analyzer-service');
const surveyService = require('../../services/survey-service');
const herbKnowledge = require('../../services/herb-knowledge-service');
const imageAssessment = require('../../services/image-assessment/image-assessment-service');
const traceService = require('../../services/trace-service');
const { DATASET_DOMAINS } = require('../../data/datasets/dataset-domains');
const { DISEASE_CLASSES } = require('../../services/image-assessment/disease-classifier');

const API_INDEX = fs.readFileSync(
    path.join(__dirname, '../../routes/api/index.js'),
    'utf8',
);

describe('Phase 0 golden contract smoke', () => {
    test('prototype 1 — standards analyzer still exposes analyze + comparison', () => {
        expect(typeof analyzer.analyzeApplication).toBe('function');
        expect(typeof analyzer.getComparison).toBe('function');
        expect(typeof analyzer.getAseanComparison).toBe('function');
        expect(analyzer.STATUS).toEqual(expect.objectContaining({
            MET: expect.any(String),
            NOT_MET: expect.any(String),
        }));
        expect(API_INDEX).toContain("router.use('/standards'");
    });

    test('prototype 2 — survey service still exposes template + stats + export', () => {
        expect(typeof surveyService.createTemplate).toBe('function');
        expect(typeof surveyService.submitResponse).toBe('function');
        expect(typeof surveyService.getTemplateStats).toBe('function');
        expect(typeof surveyService.exportResponsesCsv).toBe('function');
        expect(API_INDEX).toContain("router.use('/surveys'");
    });

    test('prototype 5 — herbs coverage KPI remains 6 species × 300 entries', () => {
        expect(herbKnowledge.KPI_TARGET_PER_HERB).toBe(300);
        expect(typeof herbKnowledge.getCoverageStats).toBe('function');
        expect(typeof herbKnowledge.listSpecies).toBe('function');
        expect(API_INDEX).toContain("router.use('/herbs'");
        const herbsRoute = fs.readFileSync(
            path.join(__dirname, '../../routes/api/herbs/herbs.js'),
            'utf8',
        );
        expect(herbsRoute).toContain("router.get('/coverage'");
    });

    test('prototype 6 — image assessment still exposes the 3 modules + 7-disease catalog', () => {
        expect(typeof imageAssessment.inspectImageQuality).toBe('function');
        expect(typeof imageAssessment.scoreProductQuality).toBe('function');
        expect(typeof imageAssessment.assessImage).toBe('function');
        expect(typeof imageAssessment.getCatalog).toBe('function');
        expect(imageAssessment.ACCURACY_TARGET).toBe(0.85);
        expect(DISEASE_CLASSES).toEqual(expect.arrayContaining([
            'HEALTHY', 'LEAF_BLIGHT', 'POWDERY_MILDEW', 'LEAF_SPOT',
            'ROOT_ROT', 'WILT', 'PEST',
        ]));
        expect(API_INDEX).toContain("router.use('/image-assessment'");
    });

    test('prototype 7 — trace QR resolvers remain the public scan doors', () => {
        expect(typeof traceService.resolveTraceByGenericQr).toBe('function');
        expect(typeof traceService.resolveTraceByPlotCycleQr).toBe('function');
        expect(API_INDEX).toContain("router.use('/trace'");
    });

    test('annex 4 — dataset export publishes exactly the 5 contracted domains', () => {
        expect(DATASET_DOMAINS.map((d) => d.key)).toEqual([
            'cultivation-logs',
            'harvest-batches',
            'trace-scans',
            'survey-responses',
            'survey-questions',
        ]);
        expect(API_INDEX).toContain("router.use('/datasets'");
    });
});
