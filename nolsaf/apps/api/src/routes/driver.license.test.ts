import express from 'express';
import request from 'supertest';
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  findDocument: vi.fn(),
  findUser: vi.fn()
}));
vi.mock('@nolsaf/prisma', () => ({
  prisma: {
    userDocument: { findFirst: h.findDocument },
    user: { findUnique: h.findUser }
  }
}));
vi.mock('../middleware/auth.js', () => ({
  requireAuth: (req: any, _res: any, next: any) => { req.user = { id: 7, role: 'DRIVER' }; next(); },
  requireRole: () => (_req: any, _res: any, next: any) => next()
}));

import router from './driver.license';

function app() {
  const server = express();
  server.use('/api/driver/license', router);
  return server;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.findDocument.mockResolvedValue({
    url: 'https://example.com/license.pdf',
    status: 'APPROVED',
    metadata: { expiresOn: '2027-03-12' }
  });
  h.findUser.mockResolvedValue({ licenseNumber: 'TZ-12345', payout: null });
});

it('uses the saved driver profile number and document expiry together', async () => {
  const response = await request(app()).get('/api/driver/license');
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({
    number: 'TZ-12345',
    expires: '2027-03-12',
    status: 'APPROVED',
    url: 'https://example.com/license.pdf'
  });
  expect(h.findDocument).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ userId: 7, type: { in: expect.arrayContaining(['DRIVER_LICENCE', 'DRIVING_LICENCE']) } })
  }));
});

it('still returns the saved number when no license document exists', async () => {
  h.findDocument.mockResolvedValue(null);
  const response = await request(app()).get('/api/driver/license');
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ number: 'TZ-12345', expires: null, url: null });
});

it('keeps the metadata endpoint consistent and reports source failures', async () => {
  const metadata = await request(app()).get('/api/driver/license/meta');
  expect(metadata.body).toEqual({ number: 'TZ-12345', expires: '2027-03-12' });
  h.findUser.mockRejectedValue(new Error('Database unavailable'));
  expect((await request(app()).get('/api/driver/license')).status).toBe(500);
});
