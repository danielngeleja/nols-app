import NolScopeDesk from "./NolScopeDesk";

export const dynamic = "force-dynamic";

export default async function NolScopeAdminPage({ searchParams }: { searchParams: Promise<{ rates?: string }> }) {
  return <NolScopeDesk opens={(await searchParams).rates ?? null} />;
}
