/**
 * lock-operator-documents.mjs
 *
 * Makes the legal documents tour operators already uploaded (registration, TIN,
 * licences, ID or passport) private in Cloudinary, and saves their new address.
 * After this, links copied earlier stop working. New uploads are locked by the
 * API itself (apps/api/src/lib/operatorDocumentFiles.ts).
 *
 * Deploy that API version FIRST: an older one cannot open a locked file.
 *
 * Looks only, changes nothing:
 *   node scripts/lock-operator-documents.mjs
 * Locks the files (type the database host the first run printed):
 *   node scripts/lock-operator-documents.mjs --apply --host=<database host>
 *
 * Uses DATABASE_URL and CLOUDINARY_* from the environment, else apps/api/.env.
 * For a database that requires TLS, set DB_TLS_CA (CA file) and, through a tunnel, DB_TLS_SERVERNAME.
 * Works only on files this database refers to, and is safe to run again.
 * Prints kinds and counts, never a document's address.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { v2 as cloudinary } from "cloudinary";

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../apps/api/.env") });

const apply = process.argv.includes("--apply");
const confirmedHost = (process.argv.find((a) => a.startsWith("--host=")) || "").slice(7);
const { DATABASE_URL, CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: api_key, CLOUDINARY_API_SECRET: api_secret } = process.env;
if (!DATABASE_URL || !cloud || !api_key || !api_secret) {
  console.error("Missing DATABASE_URL or CLOUDINARY_* settings.");
  process.exit(1);
}
cloudinary.config({ cloud_name: cloud, api_key, api_secret });

const target = new URL(DATABASE_URL.replace(/^mysql2?:/i, "http:"));
console.log(`Database host: ${target.hostname}\nCloudinary account: ${cloud}\nMode: ${apply ? "LOCK" : "look only"}\n`);
if (apply && confirmedHost !== target.hostname) {
  console.error(`Nothing was changed. To lock the files, add --host=${target.hostname}`);
  process.exit(1);
}

/** Same rule as operatorDocumentFile() in the API. */
function fileOf(url) {
  try {
    const u = new URL(url);
    const m = decodeURIComponent(u.pathname).match(/^\/([^/]+)\/(image|raw)\/upload\/(?:v\d+\/)?(agent-documents\/(?!tour-)[\w./-]+)$/);
    if (u.hostname !== "res.cloudinary.com" || !m || m[1] !== cloud || m[3].includes("..")) return null;
    const dot = m[3].lastIndexOf(".");
    return { resourceType: m[2], publicId: m[2] === "raw" || dot < m[3].lastIndexOf("/") ? m[3] : m[3].slice(0, dot) };
  } catch {
    return null;
  }
}

// Production requires TLS. Through a local tunnel the host is 127.0.0.1, so the certificate is checked against
// DB_TLS_SERVERNAME (the real database host) using the CA file in DB_TLS_CA.
const { DB_TLS_CA: tlsCa, DB_TLS_SERVERNAME: tlsName } = process.env;
const db = await mysql.createConnection({
  host: target.hostname, port: Number(target.port || 3306), database: target.pathname.slice(1).split("?")[0],
  user: decodeURIComponent(target.username), password: decodeURIComponent(target.password),
  ...(tlsCa ? { ssl: { ca: fs.readFileSync(tlsCa), rejectUnauthorized: true, ...(tlsName ? { servername: tlsName } : {}) } } : {}),
});
let failed = 0;
try {
  const [rows] = await db.execute("SELECT `id`, `type`, `url` FROM `userdocument` WHERE `url` LIKE ? ORDER BY `id`", ["%/upload/%agent-documents/%"]);
  const byUrl = new Map();
  for (const row of rows) if (fileOf(row.url)) byUrl.set(row.url, [...(byUrl.get(row.url) || []), row]);
  console.log(`${byUrl.size} public operator document file(s) found.`);
  let locked = 0;
  for (const [url, docs] of byUrl) {
    const { resourceType, publicId } = fileOf(url);
    const label = `document ${docs.map((d) => d.id).join(", ")} (${docs[0].type})`;
    if (!apply) { console.log(`  would lock ${label}`); continue; }
    try {
      let file;
      try {
        file = await cloudinary.uploader.rename(publicId, publicId, { resource_type: resourceType, type: "upload", to_type: "authenticated", overwrite: true, invalidate: true });
      } catch (error) {
        // An earlier run may have locked the file but not saved its address.
        file = await cloudinary.api.resource(publicId, { resource_type: resourceType, type: "authenticated" }).catch(() => { throw error; });
      }
      if (!String(file.secure_url || "").includes("/authenticated/")) throw new Error("the storage did not confirm the lock");
      await db.execute("UPDATE `userdocument` SET `url` = ? WHERE `url` = ?", [file.secure_url, url]);
      locked += 1;
      console.log(`  locked ${label}`);
    } catch (error) {
      failed += 1;
      console.error(`  FAILED ${label}: ${error?.message || error?.error?.message || "unknown"}. Run again to retry.`);
    }
  }
  console.log(apply ? `\nLocked ${locked}, failed ${failed}.` : "\nNothing was changed.");
} finally {
  await db.end();
}
process.exitCode = failed ? 1 : 0;
