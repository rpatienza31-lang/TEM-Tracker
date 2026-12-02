import { requireUser } from "@/lib/auth";
import { getCotLibrary } from "@/lib/cot/queries";
import { LibraryClient } from "./library-client";
import { ShareLibraryLink } from "./share-link";

export default async function CotLibraryPage() {
  const user = await requireUser();
  const isAdmin = user.role === "owner" || user.role === "admin";
  const orders = await getCotLibrary();

  return (
    <div className="flex flex-col gap-4">
      {isAdmin && <ShareLibraryLink />}
      <LibraryClient orders={orders} />
    </div>
  );
}
