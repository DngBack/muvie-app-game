import { notFound } from "next/navigation";
import { BouquetClient } from "./BouquetClient";

export default async function Page({ params }: { params: Promise<{ code: string; as: string }> }) {
  const { code, as } = await params;
  if (!/^\d{8}$/.test(code) || (as !== "play" && as !== "dm")) notFound();
  return <BouquetClient code={code} as={as} />;
}
