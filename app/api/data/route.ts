import { NextResponse } from "next/server";
import { getReading } from "@/lib/serial";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const port = searchParams.get("port");
  if (!port) {
    return NextResponse.json({ error: "Missing 'port' query parameter" }, { status: 400 });
  }
  const { state, reading } = getReading(port);
  return NextResponse.json({ state, reading });
}
