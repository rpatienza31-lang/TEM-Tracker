import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { DEV_PREVIEW_ENABLED } from "@/lib/dev-preview";

export async function updateSession(request: NextRequest) {
  // Dev preview mode impersonates a seeded user, so there's no Supabase
  // session to refresh or gate on (see src/lib/dev-preview.ts).
  if (DEV_PREVIEW_ENABLED) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isPublicPath =
    request.nextUrl.pathname.startsWith("/login") ||
    request.nextUrl.pathname.startsWith("/auth") ||
    // The public COT order form clients fill in themselves (no account).
    request.nextUrl.pathname.startsWith("/order") ||
    // The public, read-only Available Library of finished COT lessons.
    request.nextUrl.pathname.startsWith("/library") ||
    // The COT intake webhook authenticates with its own shared secret and is
    // called server-to-server (no user session), so it must not be gated.
    request.nextUrl.pathname.startsWith("/api/cot/intake");

  if (!user && !isPublicPath) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
