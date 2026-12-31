import { notFound } from "next/navigation";
import { isPart } from "../../parts";

export default async function ProgrammePart({ params }: { params: Promise<{ part: string }> }) {
  if (!isPart((await params).part)) notFound();
  return null;
}
