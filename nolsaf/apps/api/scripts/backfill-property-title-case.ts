/**
 * Apply smart title case (src/lib/propertyTitle.ts) to existing property
 * titles typed entirely in capitals or lowercase. Mixed-case titles are left
 * as the owner wrote them.
 *
 * Dry-run is the default: it lists every title it would change. --apply then
 * rewrites each one in its own transaction, rechecking the row first so a
 * title edited since the dry run is left alone, and records an audit entry
 * with the before and after text.
 *
 *   npx tsx scripts/backfill-property-title-case.ts
 *   npx tsx scripts/backfill-property-title-case.ts --apply
 */
import path from "node:path";
import dotenv from "dotenv";
import { prisma } from "@nolsaf/prisma";
import { smartTitleCase } from "../src/lib/propertyTitle.js";
import { auditRetentionFields } from "../src/lib/auditRetention.js";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
dotenv.config();

const apply = process.argv.includes("--apply");
const ACTION = "PROPERTY_TITLE_CASE_NORMALIZED";

async function main() {
  const rows: Array<{ id: number; title: string }> = await prisma.property.findMany({ select: { id: true, title: true }, orderBy: { id: "asc" } });
  const changes = rows
    .map((row) => ({ id: row.id, before: row.title, after: smartTitleCase(row.title) }))
    .filter((c) => c.after && c.after !== c.before);

  if (!apply) {
    console.log(JSON.stringify({ ok: true, mode: "dry-run", scanned: rows.length, toChange: changes.length, changes }, null, 2));
    return;
  }

  let changed = 0;
  let skipped = 0;
  for (const c of changes) {
    const done = await prisma.$transaction(async (tx: any) => {
      const claimed = await tx.property.updateMany({ where: { id: c.id, title: c.before }, data: { title: c.after } });
      if (claimed.count !== 1) return false;
      const createdAt = new Date();
      await tx.auditLog.create({
        data: {
          actorId: null,
          actorRole: "SYSTEM",
          action: ACTION,
          entity: "PROPERTY",
          entityId: c.id,
          beforeJson: { title: c.before },
          afterJson: { title: c.after },
          createdAt,
          ...auditRetentionFields(ACTION, "PROPERTY", createdAt),
        },
      });
      return true;
    });
    if (done) changed += 1;
    else skipped += 1;
  }
  console.log(JSON.stringify({ ok: true, mode: "apply", scanned: rows.length, changed, skippedEditedSinceScan: skipped }, null, 2));
}

main()
  .catch((error: any) => {
    console.error(JSON.stringify({ ok: false, error: error?.message ?? String(error) }, null, 2));
    process.exitCode = 1;
  })
  .finally(async () => {
    if (process.env.DATABASE_URL) await prisma.$disconnect();
  });
