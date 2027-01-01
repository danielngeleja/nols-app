import { policyKeys, policyWords } from "@/lib/policyFeed";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return policyKeys().map((policy) => ({ policy }));
}

/** Every word of one policy, for the phone apps. */
export async function GET(_request: Request, { params }: { params: Promise<{ policy: string }> }) {
  const words = policyWords((await params).policy);
  return words ? Response.json(words) : Response.json({ error: "Policy not found" }, { status: 404 });
}
