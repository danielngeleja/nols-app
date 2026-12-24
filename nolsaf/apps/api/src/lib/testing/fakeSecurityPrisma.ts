// Minimal in-memory Prisma for the Security Centre tables, plus the auditLog,
// user and session calls the Centre makes. Only the query shapes the security
// code uses are supported.
export function createFakeSecurityPrisma() {
  const incidents: any[] = [];
  const ruleConfigs: any[] = [];
  const tripwires: any[] = [];
  const audits: any[] = [];
  const users: any[] = [];
  const sessions: any[] = [];
  const accountControls: any[] = [];
  const passkeys: any[] = [];
  const ownerPayoutControls: any[] = [];
  const salesPartners: any[] = [];
  const adminOtps: any[] = [];
  const adminAudits: any[] = [];
  const payoutAccounts: any[] = [];
  const bookings: any[] = [];
  const paymentEvents: any[] = [];
  let seq = 1;
  let auditSeq = 1n;

  const matches = (row: any, where: any = {}): boolean =>
    Object.entries(where).every(([k, cond]: [string, any]) => {
      if (k === "OR") return (cond as any[]).some((c) => matches(row, c));
      const v = row[k];
      if (cond && typeof cond === "object" && !(cond instanceof Date)) {
        if ("in" in cond) return cond.in.map(String).includes(String(v));
        if ("gte" in cond || "lt" in cond || "gt" in cond) {
          if (cond.gte !== undefined && !(v >= cond.gte)) return false;
          if (cond.gt !== undefined && !(v > cond.gt)) return false;
          if (cond.lt !== undefined && !(v < cond.lt)) return false;
          return true;
        }
        if ("not" in cond) return cond.not === null ? v != null : v !== cond.not;
      }
      return v === cond;
    });

  const table = (rows: any[], unique: string[] = []) => ({
    async findUnique({ where }: any) {
      const [k, v] = Object.entries(where)[0];
      return rows.find((r) => r[k] === v) ?? null;
    },
    async findFirst({ where }: any = {}) {
      return rows.find((r) => matches(r, where)) ?? null;
    },
    async findMany({ where, take }: any = {}) {
      const out = rows.filter((r) => matches(r, where));
      return take ? out.slice(0, take) : out;
    },
    async create({ data }: any) {
      for (const u of unique) {
        if (data[u] != null && rows.some((r) => r[u] === data[u])) throw Object.assign(new Error("Unique"), { code: "P2002" });
      }
      const row = { id: seq++, createdAt: new Date(), updatedAt: new Date(), ...data };
      rows.push(row);
      return row;
    },
    async update({ where, data }: any) {
      const [k, v] = Object.entries(where)[0];
      const row = rows.find((r) => r[k] === v);
      if (!row) throw new Error("Not found");
      for (const [dk, dv] of Object.entries(data)) {
        if (dv && typeof dv === "object" && "increment" in (dv as any)) row[dk] = (row[dk] ?? 0) + (dv as any).increment;
        else row[dk] = dv;
      }
      row.updatedAt = new Date();
      return row;
    },
    async updateMany({ where, data }: any) {
      const hit = rows.filter((r) => matches(r, where));
      for (const r of hit) Object.assign(r, data);
      return { count: hit.length };
    },
    async deleteMany({ where }: any = {}) {
      const hit = rows.filter((r) => matches(r, where));
      for (const r of hit) rows.splice(rows.indexOf(r), 1);
      return { count: hit.length };
    },
    async count({ where }: any = {}) {
      return rows.filter((r) => matches(r, where)).length;
    },
    async upsert({ where, create, update }: any) {
      const [k, v] = Object.entries(where)[0];
      const row = rows.find((r) => r[k] === v);
      if (row) return Object.assign(row, update, { updatedAt: new Date() });
      const created = { ...create, updatedAt: new Date() };
      rows.push(created);
      return created;
    },
    async groupBy({ by, where }: any) {
      const groups = new Map<string, any>();
      for (const r of rows.filter((x) => matches(x, where))) {
        const key = by.map((b: string) => r[b]).join("|");
        const g = groups.get(key) ?? { ...Object.fromEntries(by.map((b: string) => [b, r[b]])), _count: { _all: 0 } };
        g._count._all++;
        groups.set(key, g);
      }
      return [...groups.values()];
    },
  });

  const prisma: any = {
    securityIncident: table(incidents, ["ref", "openKey"]),
    securityRuleConfig: table(ruleConfigs),
    securityTripwire: table(tripwires, ["valueHash"]),
    user: table(users),
    session: table(sessions),
    securityAccountControl: table(accountControls),
    passkey: table(passkeys),
    ownerPayoutControl: table(ownerPayoutControls),
    salesPartnerProfile: table(salesPartners),
    adminOtp: table(adminOtps),
    adminAudit: table(adminAudits),
    payoutAccount: table(payoutAccounts),
    booking: table(bookings),
    paymentEvent: table(paymentEvents),
    auditLog: {
      ...table(audits),
      async create({ data }: any) {
        const row = { id: auditSeq++, createdAt: new Date(), ...data };
        audits.push(row);
        return row;
      },
    },
    async $transaction(ops: any) {
      return typeof ops === "function" ? ops(prisma) : Promise.all(ops);
    },
  };
  const findUser = prisma.user.findUnique;
  prisma.user.findUnique = async (args: any) => {
    const user = await findUser(args);
    return user && args.select?._count ? { ...user, _count: { passkeys: passkeys.filter((p) => p.userId === user.id).length } } : user;
  };
  // ruleConfig rows are keyed by ruleKey
  prisma.securityRuleConfig.findUnique = async ({ where }: any) => ruleConfigs.find((r) => r.ruleKey === where.ruleKey) ?? null;
  // Rows keyed by userId / ownerId keep that key; the generic create adds an id.
  for (const [model, rows, key] of [["securityAccountControl", accountControls, "userId"], ["ownerPayoutControl", ownerPayoutControls, "ownerId"]] as const) {
    prisma[model].upsert = async ({ where, create, update }: any) => {
      const row = rows.find((r) => r[key] === where[key]);
      if (row) return Object.assign(row, update, { updatedAt: new Date() });
      const created = { ...create, updatedAt: new Date() };
      rows.push(created);
      return created;
    };
  }

  return { prisma, incidents, ruleConfigs, tripwires, audits, users, sessions, accountControls, passkeys, ownerPayoutControls, salesPartners, adminOtps, adminAudits, payoutAccounts, bookings, paymentEvents };
}
