import { SeatPicker } from "./SeatPicker";

export const metadata = { title: "Chọn nhân vật" };

export default async function Page({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ lost?: string; seat?: string }> }) {
  const { code } = await params;
  const sp = await searchParams;
  return <SeatPicker code={code} lost={sp.lost === "1"} preselect={sp.seat ?? null} />;
}
