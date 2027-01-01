import { policyList } from "@/lib/policyFeed";

export const dynamic = "force-static";

/** The policies and their summaries, for the phone apps. */
export function GET() {
  return Response.json({ policies: policyList() });
}
