import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");
  const rawApiUrl =
    process.env.NEXT_PUBLIC_API_URL ||
    (process.env.NODE_ENV === "production" ? "" : "http://localhost:8000");
  const apiUrl = rawApiUrl.replace(/\/+$/, "");

  if (oauthError || !apiUrl || !code || !state) {
    return NextResponse.redirect(
      new URL("/dashboard?calendar=error", request.url)
    );
  }

  return NextResponse.redirect(
    `${apiUrl}/calendar/google/client/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`
  );
}
