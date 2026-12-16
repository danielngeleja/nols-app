import { Router } from 'express';
import { AuthedRequest, requireAuth, requireRole } from '../middleware/auth.js';
import { prisma } from '@nolsaf/prisma';

const router = Router();
router.use(requireAuth as any, requireRole('DRIVER') as any);

function firstText(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

async function licenseInfo(driverId: number) {
  const [licenseDoc, user] = await Promise.all([
    prisma.userDocument.findFirst({
      where: { userId: driverId, type: { in: ['DRIVER_LICENSE', 'DRIVER_LICENCE', 'LICENSE', 'DRIVING_LICENSE', 'DRIVING_LICENCE'] } },
      orderBy: { id: 'desc' },
      select: { url: true, status: true, metadata: true }
    }),
    prisma.user.findUnique({
      where: { id: driverId },
      select: { licenseNumber: true, payout: true }
    })
  ]);
  const meta = licenseDoc?.metadata && typeof licenseDoc.metadata === 'object' && !Array.isArray(licenseDoc.metadata)
    ? licenseDoc.metadata as Record<string, unknown>
    : {};
  const payout = user?.payout && typeof user.payout === 'object' && !Array.isArray(user.payout)
    ? user.payout as Record<string, unknown>
    : {};
  const extras = payout.profileExtras && typeof payout.profileExtras === 'object' && !Array.isArray(payout.profileExtras)
    ? payout.profileExtras as Record<string, unknown>
    : {};
  return {
    url: licenseDoc?.url || null,
    status: licenseDoc?.status || null,
    number: firstText(user?.licenseNumber, extras.licenseNumber, meta.number, meta.licenseNumber, meta.license_number, payout.licenseNumber),
    expires: firstText(meta.expiresOn, meta.expiresAt, meta.expires, meta.expiryDate, meta.expiry, meta.licenseExpiresOn, meta.expirationDate, meta.expires_at, meta.expiration_date, payout.licenseExpires)
  };
}

router.get('/meta', (async (req: AuthedRequest, res: any) => {
  try {
    const { number, expires } = await licenseInfo(req.user!.id);
    return res.json({ number, expires });
  } catch (err: any) {
    console.error('GET /api/driver/license/meta failed:', err?.message || err);
    return res.status(500).json({ error: 'Failed to load license details' });
  }
}) as any);

router.get('/', (async (req: AuthedRequest, res: any) => {
  try {
    return res.json(await licenseInfo(req.user!.id));
  } catch (err: any) {
    console.error('GET /api/driver/license failed:', err?.message || err);
    return res.status(500).json({ error: 'Failed to load license' });
  }
}) as any);

export default router;
