import { Suspense } from "react";
import type { Metadata } from "next";

import { getPublicCotLibrary } from "@/lib/cot/queries";
import { PublicLibraryClient } from "./public-library-client";

export const metadata: Metadata = {
  title: "Available Lessons (COT) · TEM",
  description: "Browse ready-made customized lessons from Teacher Eva & Manuel Educational Services.",
};

// Always render fresh so newly finished lessons appear without a redeploy.
export const dynamic = "force-dynamic";

export default async function PublicLibraryPage() {
  const lessons = await getPublicCotLibrary();
  return (
    <div className="min-h-full bg-white">
      <Suspense>
        <PublicLibraryClient lessons={lessons} />
      </Suspense>
    </div>
  );
}
