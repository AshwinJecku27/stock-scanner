import { NextResponse, type NextRequest } from "next/server";
import { isAuthorizedBasic } from "@/lib/auth";

/** Admin areas (pages + their server actions) require Basic auth. */
export function middleware(req: NextRequest) {
  if (isAuthorizedBasic(req.headers.get("authorization"), process.env.ADMIN_PASSWORD)) {
    return NextResponse.next();
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Daily 5 Stocks admin", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/settings/:path*", "/paper/:path*", "/watchlist/:path*"],
};
