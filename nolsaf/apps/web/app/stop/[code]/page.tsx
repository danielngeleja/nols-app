import type { Metadata } from "next";
import PublicHeader from "@/components/PublicHeader";
import PublicFooter from "@/components/PublicFooter";
import StopMessages from "./StopMessages";

export const metadata: Metadata = { title: "Stop messages", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Where "Acha/Stop" in an offer SMS leads. */
export default async function StopMessagesPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <PublicHeader />
      <main className="public-container flex flex-1 items-center justify-center py-12"><StopMessages code={code} /></main>
      <PublicFooter />
    </div>
  );
}
