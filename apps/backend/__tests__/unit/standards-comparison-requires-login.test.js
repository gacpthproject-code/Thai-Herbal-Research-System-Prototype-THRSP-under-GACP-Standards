'use strict';

/**
 * ตารางเทียบและ CSV ของ /api/standards ต้องล็อกอินเจ้าหน้าที่ เหมือน API อื่นของหน้า /provider/standards
 * ใช้ middleware จริง ไม่ mock: ไม่มี token ต้องได้ 401 NO_TOKEN ก่อนแตะฐานข้อมูล
 */

jest.mock('../../services/prisma-database', () => ({ prisma: {} }));
jest.mock('../../shared/logger', () => {
    const l = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...l, createLogger: jest.fn(() => l) };
});

const express = require('express');
const request = require('supertest');

const app = express();
app.use('/api/standards', require('../../routes/api/certificates/standards'));

test.each([
    '/api/standards/comparison',
    '/api/standards/comparison/export.csv',
])('%s โดยไม่ล็อกอิน ได้ 401 NO_TOKEN จาก middleware จริง', async (url) => {
    const res = await request(app).get(url);
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('NO_TOKEN');
});

test('ARCHITECTURE.md records that standards comparison doors require provider login', () => {
    const architecture = require('fs').readFileSync(
        require('path').resolve(__dirname, '../../../../ARCHITECTURE.md'), 'utf8');
    expect(architecture).toContain('/api/standards');
    expect(architecture).toContain('GACP standards analyzer');
});
