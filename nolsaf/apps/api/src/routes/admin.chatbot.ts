import { operatorSupportContext, changeOperatorSupport } from "../lib/operatorSupport.js";
import { Router, Request, Response } from "express";
import { z } from "zod";
import { prisma } from "@nolsaf/prisma";
import { requireAuth, requireRole, blockImpersonated, AuthedRequest } from "../middleware/auth";
import { CONVERSATION_STATUS, HANDOFF_REASON, MESSAGE_ROLE, OPEN_CONVERSATION_STATUSES, isAwaitingNotice } from "../lib/twiga/handoff";
import { markAgentRead, readReceipts } from "../lib/twiga/readReceipts";
import { HOME_REQUEST_TITLE, homeKeysIn, linkPastedHomes, tellHomeAnswer } from "../lib/twiga/homeRequest";
import { HOME_ENTITY, HOME_GIVEN, askInChat, chosenPartner, homeOnDesk, homePartners, homeTrips, readAsk, tellHomePartner } from "../lib/salesHomeRequests";
import { mailHomePartner } from "../lib/salesHomeEmail";
import { homeRequestRef } from "../lib/salesReference";
import { partnerLabels } from "../lib/salesVisitRequests";
import { notifyUser } from "../lib/notifications";
import { auditOrThrow } from "../lib/audit";
import { sanitizeText } from "../lib/sanitize";

const router = Router();

// All routes require admin authentication
router.use(requireAuth as any, requireRole("ADMIN") as any);

/** Longest agent reply we accept, matching the visitor-side message limit. */
const replySchema = z.object({
  content: z
    .string()
    .min(1, "Reply cannot be empty")
    .max(5000, "Reply is too long (maximum 5000 characters)")
    .refine((value) => value.trim().length > 0, "Reply cannot be only whitespace"),
});

function conversationId(req: Request): number | null {
  const id = Number(req.params.id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function supportAction(req:Request,res:Response,id:number,action:"CLAIM"|"REPLY"|"RESOLVE"|"REOPEN"|"ESCALATE",content=""){
  try{const result=await changeOperatorSupport(prisma,req,id,action,content);if(!result)return false;res.json({success:true,...result});return true;}
  catch(error:any){res.status(error.status||503).json({error:error.status?error.message:"Support action could not be confirmed. Refresh before retrying."});return true;}
}

// GET /api/admin/chatbot/follow-up-count - chats waiting on a person nobody has picked up (sidebar badge)
router.get("/follow-up-count", async (req: Request, res: Response) => {
  try {
    // Status, not the legacy needsFollowUp flag: the old keyword matcher set
    // that flag on ordinary Twiga chats, and those rows kept the badge lit
    // with nothing for anyone to do.
    // @ts-ignore - Prisma Client needs regeneration after schema changes
    const count = await prisma.chatbotConversation.count({
      where: { status: CONVERSATION_STATUS.AWAITING_AGENT },
    });
    return res.json({ success: true, count });
  } catch (error: any) {
    console.error("Get follow-up count error:", error);
    return res.status(500).json({ error: "Failed to fetch follow-up count" });
  }
});

// GET /api/admin/chatbot/stats - Get analytics and statistics
router.get("/stats", async (req: Request, res: Response) => {
  try {
    const { days = "7" } = req.query;
    const daysNum = parseInt(days as string, 10) || 7;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - daysNum);
    startDate.setHours(0, 0, 0, 0); // Start of day

    // Get basic counts
    const [
      totalConversations,
      needsFollowUpCount,
      followedUpCount,
      recentConversations,
    ] = await Promise.all([
      // Total conversations
      // @ts-ignore - Prisma Client needs regeneration after schema changes
      prisma.chatbotConversation.count(),
      // Open: waiting for an agent or with one. Key names kept for existing callers.
      // @ts-ignore - Prisma Client needs regeneration after schema changes
      prisma.chatbotConversation.count({ where: { status: { in: [...OPEN_CONVERSATION_STATUSES] } } }),
      // Resolved, by an agent or by the 12-hour quiet rule
      // @ts-ignore - Prisma Client needs regeneration after schema changes
      prisma.chatbotConversation.count({ where: { status: CONVERSATION_STATUS.RESOLVED } }),
      // Recent conversations (last 24 hours)
      // @ts-ignore - Prisma Client needs regeneration after schema changes
      prisma.chatbotConversation.count({
        where: { createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      }),
    ]);

    // Get conversations by day with error handling
    let conversationsByDay: Array<{ date: string; count: number }> = [];
    try {
      const conversationsByDayRaw = await prisma.$queryRaw<any>`
        SELECT DATE(createdAt) as date, COUNT(*) as count
        FROM chatbot_conversations
        WHERE createdAt >= ${startDate}
        GROUP BY DATE(createdAt)
        ORDER BY date ASC
      `;

      conversationsByDay = (conversationsByDayRaw || []).map((row: any) => {
        let dateStr = row.date;
        // Handle different date formats from MySQL
        if (dateStr instanceof Date) {
          dateStr = dateStr.toISOString().split('T')[0];
        } else if (typeof dateStr === 'string') {
          // MySQL DATE() returns YYYY-MM-DD format, use as-is
          dateStr = dateStr.split('T')[0];
        } else if (dateStr) {
          dateStr = String(dateStr).split('T')[0];
        }
        return {
          date: dateStr || '',
          count: Number(row.count) || 0,
        };
      });
    } catch (err: any) {
      console.error("Error fetching conversations by day:", err);
      // Continue with empty array
    }

    // Get top languages with error handling
    let topLanguages: Array<{ language: string; count: number }> = [];
    try {
      const topLanguagesRaw = await prisma.$queryRaw<any>`
        SELECT language, COUNT(*) as count
        FROM chatbot_conversations
        WHERE createdAt >= ${startDate}
        GROUP BY language
        ORDER BY count DESC
        LIMIT 5
      `;

      topLanguages = (topLanguagesRaw || []).map((row: any) => ({
        language: String(row.language || ''),
        count: Number(row.count) || 0,
      }));
    } catch (err: any) {
      console.error("Error fetching top languages:", err);
      // Continue with empty array
    }

    return res.json({
      success: true,
      stats: {
        total: totalConversations,
        needsFollowUp: needsFollowUpCount,
        followedUp: followedUpCount,
        recent: recentConversations,
        conversationsByDay,
        topLanguages,
      },
    });
  } catch (error: any) {
    console.error("Get chatbot stats error:", error);
    console.error("Error stack:", error?.stack);
    return res.status(500).json({ 
      error: "Failed to fetch stats", 
      message: error?.message || "Unknown error" 
    });
  }
});

// GET /api/admin/chatbot/conversations - Get all conversations that need follow-up
router.get("/conversations", async (req: Request, res: Response) => {
  try {
    const { needsFollowUp, status, page = 1, pageSize = 20, sortBy = "updatedAt", sortOrder = "desc" } = req.query;
    const skip = (Number(page) - 1) * Number(pageSize);
    const take = Number(pageSize);

    const where: any = {};
    if (req.query.source === "operator") where.sessionId = { startsWith: "partner-support:" };
    // `status` is the lifecycle filter. `needsFollowUp` is kept so existing
    // callers keep working while the console moves across.
    if (typeof status === "string" && status.length > 0) {
      const wanted = status.split(",").map((s) => s.trim()).filter(Boolean);
      const allowed = wanted.filter((s) =>
        (Object.values(CONVERSATION_STATUS) as string[]).includes(s)
      );
      if (allowed.length > 0) where.status = { in: allowed };
    } else if (needsFollowUp === "true") {
      where.needsFollowUp = true;
    } else if (needsFollowUp === "false") {
      where.needsFollowUp = false;
    }

    // @ts-ignore - Prisma Client needs regeneration after schema changes
    const [conversations, total] = await Promise.all([
      // @ts-ignore - Prisma Client needs regeneration after schema changes
      prisma.chatbotConversation.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              name: true, fullName: true,
              email: true,
              phone: true,
            },
          },
          messages: {
            where: { role: { not: "support_context" } },
            orderBy: { createdAt: "desc" },
            take: 1, // Get last message for preview
          },
          _count: {
            select: { messages: { where: { role: { not: "support_context" } } } },
          },
        },
        orderBy: { [sortBy as string]: sortOrder as "asc" | "desc" },
        skip,
        take,
      }),
      // @ts-ignore
      prisma.chatbotConversation.count({ where }),
    ]);

    // What each home request asks for, so the list says it instead of Twiga's thank you.
    const homes = conversations.filter((conv: any) => conv.handoffReason === HANDOFF_REASON.HOME_REQUEST).map((conv: any) => conv.id);
    const homeRequests = new Map<number, string>();
    // And which partner is looking, so nobody sends a second one.
    const homeWith = new Map<number, { name: string; stage: string }>();
    if (homes.length) {
      const asked = await prisma.chatbotMessage.findMany({
        where: { conversationId: { in: homes }, role: MESSAGE_ROLE.USER, content: { startsWith: HOME_REQUEST_TITLE } },
        orderBy: { id: "asc" },
        select: { id: true, conversationId: true, content: true },
      });
      for (const one of asked) homeRequests.set(one.conversationId, one.content);
      try {
        const last = new Map<number, number>(asked.map((one: { id: number; conversationId: number }) => [one.conversationId, one.id] as [number, number])), trips = await homeTrips(prisma, [...last.values()]);
        const names = await partnerLabels(prisma, [...trips.values()].map((trip) => trip.partnerId));
        for (const [chatId, messageId] of last) { const trip = trips.get(messageId); if (trip) homeWith.set(chatId, { name: names.get(trip.partnerId)?.name ?? "A partner", stage: trip.stage }); }
      } catch (error: any) { console.warn("[home-request] who is looking was not read:", error?.message); }
    }

    return res.json({
      success: true,
      conversations: conversations.map((conv: any) => ({
        id: conv.id,
        sessionId: conv.sessionId,
        userId: conv.userId,
        userName: conv.user?.fullName || conv.user?.name || null,
        userEmail: conv.user?.email || null,
        userPhone: conv.user?.phone || null,
        language: conv.language,
        needsFollowUp: conv.needsFollowUp,
        followUpNotes: conv.followUpNotes,
        followedUpAt: conv.followedUpAt,
        followedUpBy: conv.followedUpBy,
        status: conv.status,
        assignedToId: conv.assignedToId,
        handoffReason: conv.handoffReason,
        homeRequest: homeRequests.get(conv.id) ?? null,
        homeWith: homeWith.get(conv.id) ?? null,
        handoffAt: conv.handoffAt,
        resolvedAt: conv.resolvedAt,
        lastMessage: conv.messages[0]?.content || null,
        lastMessageTime: conv.messages[0]?.createdAt || null,
        messageCount: conv._count.messages,
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt,
      })),
      total,
      page: Number(page),
      pageSize: Number(pageSize),
    });
  } catch (error: any) {
    console.error("Get chatbot conversations error:", error);
    return res.status(500).json({ error: "Failed to fetch conversations" });
  }
});

// GET /api/admin/chatbot/conversations/:id - Get full conversation details
router.get("/conversations/:id", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    // @ts-ignore - Prisma Client needs regeneration after schema changes
    const conversation = await prisma.chatbotConversation.findUnique({
      where: { id: Number(id) },
      include: {
        user: {
          select: {
            id: true,
            name: true, fullName: true,
            email: true,
            phone: true,
          },
        },
        messages: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!conversation) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    // Opening the thread is reading it: the visitor's messages turn blue.
    // Best effort and safe before the receipts migration is applied.
    const agentLastReadAt = await markAgentRead(conversation.id);
    const { visitorLastReadAt } = await readReceipts(conversation.id);

    // Who closed it, for the Resolved panel. A removed admin simply shows no name.
    const followedUpByUser = conversation.followedUpBy
      ? await prisma.user.findUnique({ where: { id: conversation.followedUpBy }, select: { name: true } }).catch(() => null)
      : null;

    // Who is looking, when they asked us to find a home. The chat still opens without it.
    const home = await homeOnDesk(prisma, conversation.id).catch((error: any) => { console.warn("[home-request] who is looking was not read:", error?.message); return null; });

    return res.json({
      success: true,
      conversation: {
        home,
        supportContext: await operatorSupportContext(prisma,conversation),
        agentLastReadAt,
        visitorLastReadAt,
        id: conversation.id,
        sessionId: conversation.sessionId,
        userId: conversation.userId,
        userName: conversation.user?.fullName || conversation.user?.name || null,
        userEmail: conversation.user?.email || null,
        userPhone: conversation.user?.phone || null,
        language: conversation.language,
        needsFollowUp: conversation.needsFollowUp,
        followUpNotes: conversation.followUpNotes,
        followedUpAt: conversation.followedUpAt,
        followedUpBy: conversation.followedUpBy,
        followedUpByName: followedUpByUser?.name ?? null,
        status: conversation.status,
        assignedToId: conversation.assignedToId,
        handoffReason: conversation.handoffReason,
        handoffAt: conversation.handoffAt,
        resolvedAt: conversation.resolvedAt,
        // The repeated "added to the thread" notices are noise for the agent too.
        messages: conversation.messages.filter((msg: any) => !isAwaitingNotice(msg.content) && msg.role !== "support_context").map((msg: any) => ({
          id: msg.id,
          role: msg.role,
          content: msg.content,
          authorId: msg.authorId ?? null,
          timestamp: msg.createdAt,
        })),
        createdAt: conversation.createdAt,
        updatedAt: conversation.updatedAt,
      },
    });
  } catch (error: any) {
    console.error("Get conversation error:", error);
    return res.status(500).json({ error: "Failed to fetch conversation" });
  }
});

// POST /api/admin/chatbot/conversations/:id/follow-up - Mark conversation as followed up
router.post("/conversations/:id/follow-up", async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;
    const authedReq = req as AuthedRequest;
    const adminId = authedReq.user!.id;

    // @ts-ignore - Prisma Client needs regeneration after schema changes
    const conversation = await prisma.chatbotConversation.update({
      where: { id: Number(id) },
      data: {
        needsFollowUp: false,
        followUpNotes: notes || null,
        followedUpAt: new Date(),
        followedUpBy: adminId,
        updatedAt: new Date(),
      },
    });

    return res.json({
      success: true,
      conversation: {
        id: conversation.id,
        needsFollowUp: conversation.needsFollowUp,
        followUpNotes: conversation.followUpNotes,
        followedUpAt: conversation.followedUpAt,
        followedUpBy: conversation.followedUpBy,
      },
    });
  } catch (error: any) {
    console.error("Mark follow-up error:", error);
    return res.status(500).json({ error: "Failed to mark follow-up" });
  }
});

/**
 * POST /api/admin/chatbot/conversations/:id/reply
 *
 * Write a human reply into the visitor's thread. This is the endpoint the whole
 * handoff exists for: before it, an admin could only record an internal note
 * that the person who asked for help never saw.
 *
 * Impersonation is blocked. An admin acting as someone else must not be able to
 * speak to a customer as support, because the transcript would attribute it to
 * the impersonated account and there would be no way to tell who really wrote it.
 */
router.post(
  "/conversations/:id/reply",
  blockImpersonated as any,
  async (req: Request, res: Response) => {
    try {
      const id = conversationId(req);
      if (id === null) return res.status(400).json({ error: "Invalid conversation id" });

      const parsed = replySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: "Validation failed",
          details: parsed.error.issues.map((e) => ({
            field: e.path.join("."),
            message: e.message,
          })),
        });
      }

      const adminId = (req as AuthedRequest).user!.id;

      if (await supportAction(req,res,id,"REPLY",parsed.data.content)) return;

    const conversation = await prisma.chatbotConversation.findUnique({
        where: { id },
        select: { id: true, language: true, assignedToId: true },
      });
      if (!conversation) return res.status(404).json({ error: "Conversation not found" });

      // Replying means everything before this reply was read. Outside the
      // transaction on purpose: a receipt must never be able to fail a reply.
      void markAgentRead(id);

      const content = await linkPastedHomes(parsed.data.content.trim());
      const [message] = await prisma.$transaction([
        prisma.chatbotMessage.create({
          data: {
            conversationId: id,
            role: MESSAGE_ROLE.AGENT,
            content,
            language: conversation.language,
            authorId: adminId,
          },
        }),
        prisma.chatbotConversation.update({
          where: { id },
          data: {
            // Replying takes ownership. Claiming first is optional, not a gate:
            // making someone click claim before they can answer just adds a step
            // between a waiting visitor and their reply.
            status: CONVERSATION_STATUS.AGENT_ACTIVE,
            assignedToId: conversation.assignedToId ?? adminId,
            resolvedAt: null,
            // The thread is now being handled, so it leaves the unanswered queue.
            needsFollowUp: false,
            updatedAt: new Date(),
          },
        }),
      ]);
      void tellHomeAnswer(id, message.content);
      if (homeKeysIn(message.content).length) void tellHomePartner(prisma, id, "shared");

      return res.json({
        success: true,
        message: {
          id: message.id,
          role: message.role,
          content: message.content,
          authorId: message.authorId,
          timestamp: message.createdAt,
        },
      });
    } catch (error: any) {
      console.error("Agent reply error:", error);
      return res.status(500).json({ error: "Failed to send reply" });
    }
  }
);

/** POST /api/admin/chatbot/conversations/:id/claim - take ownership without replying yet. */
router.post("/conversations/:id/claim", blockImpersonated as any, async (req: Request, res: Response) => {
  try {
    const id = conversationId(req);
    if (id === null) return res.status(400).json({ error: "Invalid conversation id" });

    const adminId = (req as AuthedRequest).user!.id;

    if (await supportAction(req,res,id,"CLAIM","")) return;

    const conversation = await prisma.chatbotConversation.update({
      where: { id },
      data: {
        status: CONVERSATION_STATUS.AGENT_ACTIVE,
        assignedToId: adminId,
        needsFollowUp: false,
        resolvedAt: null,
        updatedAt: new Date(),
      },
      select: { id: true, status: true, assignedToId: true },
    });

    return res.json({ success: true, conversation });
  } catch (error: any) {
    console.error("Claim conversation error:", error);
    return res.status(500).json({ error: "Failed to claim conversation" });
  }
});

/**
 * POST /api/admin/chatbot/conversations/:id/resolve - close the thread.
 *
 * `notes` are internal. They are stored on the conversation, never written as a
 * message, so nothing here reaches the visitor.
 */
router.post("/conversations/:id/resolve", blockImpersonated as any, async (req: Request, res: Response) => {
  try {
    const id = conversationId(req);
    if (id === null) return res.status(400).json({ error: "Invalid conversation id" });

    const adminId = (req as AuthedRequest).user!.id;
    const notes = typeof req.body?.notes === "string" ? req.body.notes.slice(0, 5000) : null;

    if (await supportAction(req,res,id,"RESOLVE",typeof req.body?.notes === "string" ? req.body.notes.slice(0,5000) : "")) return;

    const conversation = await prisma.chatbotConversation.update({
      where: { id },
      data: {
        status: CONVERSATION_STATUS.RESOLVED,
        resolvedAt: new Date(),
        needsFollowUp: false,
        followedUpAt: new Date(),
        followedUpBy: adminId,
        ...(notes ? { followUpNotes: notes } : {}),
        updatedAt: new Date(),
      },
      select: { id: true, status: true, resolvedAt: true },
    });
    void tellHomePartner(prisma, id, "ended");

    return res.json({ success: true, conversation });
  } catch (error: any) {
    console.error("Resolve conversation error:", error);
    return res.status(500).json({ error: "Failed to resolve conversation" });
  }
});

/** POST /api/admin/chatbot/conversations/:id/reopen - put a closed thread back in the queue. */
router.post("/conversations/:id/reopen", blockImpersonated as any, async (req: Request, res: Response) => {
  try {
    const id = conversationId(req);
    if (id === null) return res.status(400).json({ error: "Invalid conversation id" });

    if (await supportAction(req,res,id,"REOPEN","")) return;

    const conversation = await prisma.chatbotConversation.update({
      where: { id },
      data: {
        status: CONVERSATION_STATUS.AWAITING_AGENT,
        resolvedAt: null,
        needsFollowUp: true,
        updatedAt: new Date(),
      },
      select: { id: true, status: true },
    });

    return res.json({ success: true, conversation });
  } catch (error: any) {
    console.error("Reopen conversation error:", error);
    return res.status(500).json({ error: "Failed to reopen conversation" });
  }
});

/** The home request of an open chat, or why it cannot be given to anyone. */
async function homeToGive(id: number | null) {
  if (id === null) return "Invalid conversation id";
  const [chat, asked] = await Promise.all([prisma.chatbotConversation.findUnique({ where: { id }, select: { userId: true, status: true } }), askInChat(prisma, id)]);
  const ask = asked && readAsk(asked.content);
  if (!chat || !asked || !ask) return "This visitor has not asked for a home.";
  if (!chat.userId) return "They have no account yet, so nobody could answer them.";
  if (chat.status === CONVERSATION_STATUS.RESOLVED) return "This chat is resolved.";
  return { messageId: asked.id, ask };
}

// GET /api/admin/chatbot/conversations/:id/home-partners - who could look for this home, best first
router.get("/conversations/:id/home-partners", async (req: Request, res: Response) => {
  try {
    const home = await homeToGive(conversationId(req));
    if (typeof home === "string") return res.status(409).json({ error: home });
    res.setHeader("Cache-Control", "no-store");
    return res.json({ partners: await homePartners(prisma, home.ask) });
  } catch (error: any) {
    console.error("Home partners error:", error?.message || error);
    return res.status(500).json({ error: "The partners could not be read. Please try again." });
  }
});

const givenSchema = z.object({ partner: z.string().max(40), ask: z.string().trim().max(300).transform((text) => sanitizeText(text)).nullish() }).strict();

/** POST /api/admin/chatbot/conversations/:id/home-partner - give the request to one Sales Partner. They see the request, never who asked. */
router.post("/conversations/:id/home-partner", blockImpersonated as any, async (req: Request, res: Response) => {
  try {
    const id = conversationId(req), body = givenSchema.safeParse(req.body ?? {}), home = await homeToGive(id);
    if (!body.success) return res.status(400).json({ error: "Choose a partner." });
    if (typeof home === "string") return res.status(409).json({ error: home });
    const partner = await chosenPartner(prisma, body.data.partner, home.ask);
    if (!partner) return res.status(409).json({ error: "This partner cannot take it now. Choose another." });
    const before = (await homeTrips(prisma, [home.messageId])).get(home.messageId);
    if (before?.partnerId === partner.id && before.stage !== "NONE") return res.status(409).json({ error: `${partner.name} has it already.` });
    await auditOrThrow(prisma, req as any, HOME_GIVEN, HOME_ENTITY, before ? { partnerId: before.partnerId, stage: before.stage } : null, { chatId: id, partnerId: partner.id, ask: body.data.ask || null }, home.messageId);
    const path = `/sales/home-requests?open=${homeRequestRef(home.messageId)}`;
    await notifyUser(partner.userId, "sales_home_request", { place: home.ask.near, actionPath: path });
    void mailHomePartner(prisma, partner.userId, { title: `Find a home near ${home.ask.near}`, body: "A visitor is coming and has not found a home there. NoLSAF chose you to look. Open the request to see what they need, then offer a place or say that there is nothing there.", path });
    if (before && before.partnerId !== partner.id && before.stage !== "NONE") {
      const former = await prisma.salesPartnerProfile.findUnique({ where: { id: before.partnerId }, select: { userId: true } });
      if (former) await notifyUser(former.userId, "sales_home_request_moved", { place: home.ask.near, actionPath: "/sales/home-requests" });
    }
    return res.json({ success: true, name: partner.name });
  } catch (error: any) {
    console.error("Give home request error:", error?.message || error);
    return res.status(500).json({ error: "The request was not sent. Please try again." });
  }
});

router.post("/conversations/:id/support-escalate",blockImpersonated as any,async(req,res)=>{
  const id=conversationId(req),reason=typeof req.body?.reason==="string"?req.body.reason.trim():"";
  if(!id||reason.length<5||reason.length>1000)return res.status(400).json({error:"Add an escalation reason of 5 to 1000 characters."});
  if(!await supportAction(req,res,id,"ESCALATE",reason))return res.status(404).json({error:"Operator support thread not found."});
});

export default router;

