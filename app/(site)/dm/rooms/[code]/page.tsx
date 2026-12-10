import { redirect } from "next/navigation";
import { getDmSession } from "@/lib/server/auth";
import { Header } from "@/lib/ui/Brand";
import { LogoutButton } from "@/lib/ui/LogoutButton";
import { RoomHub } from "./RoomHub";

export const metadata = { title: "Quản lý phòng" };
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const session = await getDmSession();
  if (!session?.profile) redirect(`/dm/login?next=/dm/rooms/${code}`);
  return (
    <>
      <Header right={<LogoutButton />} />
      <RoomHub code={code} />
    </>
  );
}
