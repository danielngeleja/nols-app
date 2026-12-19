import { NextFunction, Response } from "express";
import { AuthedRequest } from "./auth.js";
import { markDoorGuard } from "../lib/security/doorGuard.js";

// Accept any of these roles as “admin”
const ADMIN_ROLES = new Set(["ADMIN", "ADMIN_SUPER", "ADMIN_OPS", "ADMIN_SUPPORT"]);

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: "Unauthorized" });
  if (!ADMIN_ROLES.has(req.user.role)) return res.status(403).json({ error: "Admin only" });
  next();
}
// Checks the role but relies on an earlier guard to have verified the token.
markDoorGuard(requireAdmin, { authenticates: false, role: "ADMIN" });
