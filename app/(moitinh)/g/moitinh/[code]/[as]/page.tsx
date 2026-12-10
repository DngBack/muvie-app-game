import { notFound } from "next/navigation";
import { MoitinhClient } from "./MoitinhClient";

export default async function Page({ params }: { params: Promise<{ code: string; as: string }> }) {
  const { code, as } = await params;
  if (!/^\d{8}$/.test(code) || (as !== "play" && as !== "dm")) notFound();
  return <MoitinhClient code={code} as={as} />;
}
