import { operatorNotificationScope } from "../lib/operatorNotificationScope.js";
import { operatorNotificationShortcut } from "../lib/operatorNotificationShortcut.js";
import { Router } from "express";
import { prisma } from "@nolsaf/prisma";
import { z } from "zod";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth.js";
import { limitAgentPortalRead } from "../middleware/rateLimit.js";
import { agentNotificationAction } from "../lib/agentNotificationAction.js";
import { deleteReadNotification,deleteReadNotifications, fetchNotifications, markNotificationRead } from "../services/notifications";

const router = Router();
router.use(requireAuth as any, requireRole("AGENT") as any);

// Tour operations, company and security updates only; the shared system type also
// contains other roles' messages, so every operation applies the same role scope.
const AGENT_INBOX_TYPES = ["agent", "cancellation", "system"];

const listQuerySchema = z
  .object({
    tab: z.enum(["unread", "viewed"]).optional(),
    page: z
      .string()
      .regex(/^\d+$/)
      .optional()
      .default("1")
      .transform((v) => Number(v) || 1),
    pageSize: z
      .string()
      .regex(/^\d+$/)
      .optional()
      .default("20")
      .transform((v) => Math.min(Math.max(Number(v) || 20, 1), 100)),
  })
  .strict();

const idParamsSchema = z
  .object({
    id: z.string().regex(/^\d+$/),
  })
  .strict();

// GET /api/agent/notifications?tab=unread|viewed&page=1&pageSize=20
router.get(
  "/",
  limitAgentPortalRead as any,
  (async (req: AuthedRequest, res: any) => {
    const userId = req.user!.id;

    const parsed = listQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) return res.status(400).json({ ok: false, error: "invalid_query" });

    const tab = parsed.data.tab ?? "unread";
    const page = parsed.data.page;
    const pageSize = parsed.data.pageSize;

    const result: any = await fetchNotifications({ tab: tab as any, page, pageSize, userId, types: AGENT_INBOX_TYPES, scope: operatorNotificationScope } as any);
    if (!Array.isArray(result?.items) || !Number.isSafeInteger(result.total) || !Number.isSafeInteger(result.totalUnread)) return res.status(503).json({ error: "Operator inbox could not be verified. Please refresh." });
    // Each notification carries its shortcut: the page to open and whether the operator must act.
    if (Array.isArray(result?.items)) {
      result.items = result.items.map((item: any) => ({ ...item, meta: { ...(item.meta || {}), operatorShortcut: operatorNotificationShortcut(item.meta, item.type) }, action: agentNotificationAction(item.meta, item.type) }));
    }
    return res.json(result);
  }) as any
);

router.get("/:id",limitAgentPortalRead as any,(async(req:AuthedRequest,res:any)=>{
  const id=Number(req.params.id);if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:"Invalid notification"});
  const item=await prisma.notification.findFirst({where:{id,userId:req.user!.id,type:{in:AGENT_INBOX_TYPES},AND:[operatorNotificationScope]}});
  if(!item)return res.status(404).json({error:"This notification is no longer available in your operator inbox."});
  return res.json({ok:true,item:{...item,meta:{...((item.meta as any)||{}),operatorShortcut:operatorNotificationShortcut(item.meta,item.type)}}});
}) as any);

router.post(
  "/mark-all-read",
  limitAgentPortalRead as any,
  (async (req: AuthedRequest, res: any) => {
    const result = await prisma.notification.updateMany({
      where: { userId: req.user!.id, type: { in: AGENT_INBOX_TYPES }, unread: true, AND: [operatorNotificationScope] },
      data: { unread: false, readAt: new Date() },
    });
    return res.json({ ok: true, updated: result.count });
  }) as any
);

// POST /api/agent/notifications/:id/mark-read
router.post(
  "/:id/mark-read",
  limitAgentPortalRead as any,
  (async (req: AuthedRequest, res: any) => {
    const params = idParamsSchema.safeParse(req.params ?? {});
    if (!params.success) return res.status(400).json({ ok: false, error: "invalid_id" });

    const id = Number(params.data.id);
    if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ ok: false, error: "invalid_id" });

    const userId = req.user!.id;
    const r = await markNotificationRead(id, undefined, userId, { types: AGENT_INBOX_TYPES, scope: operatorNotificationScope });
    if (!r.ok) return res.status(404).json(r);
    return res.json(r);
  }) as any
);

router.delete(
  "/read",
  limitAgentPortalRead as any,
  (async (req: AuthedRequest, res: any) => {
    const result = await deleteReadNotifications({ userId: req.user!.id, types: AGENT_INBOX_TYPES, scope: operatorNotificationScope });
    if (!result.ok) return res.status(500).json(result);
    return res.json(result);
  }) as any
);

router.delete(
  "/:id",
  limitAgentPortalRead as any,
  (async (req: AuthedRequest, res: any) => {
    const params = idParamsSchema.safeParse(req.params ?? {});
    if (!params.success) return res.status(400).json({ ok: false, error: "invalid_id" });
    const result = await deleteReadNotification(Number(params.data.id), undefined, req.user!.id, { types: AGENT_INBOX_TYPES, scope: operatorNotificationScope });
    if (!result.ok) return res.status(404).json(result);
    return res.json(result);
  }) as any
);

export default router;
