import { NextResponse } from "next/server";
import { getDevices, setDevices } from "@/lib/alerts";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ devices: await getDevices() });
  } catch (err) {
    return NextResponse.json({ devices: [], error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const body = await request.json();
    const devices = Array.isArray(body?.devices) ? body.devices : [];
    const cleaned = devices
      .filter((d: any): d is { name: string; url: string } => d && typeof d.name === "string" && typeof d.url === "string" && d.name.trim() && d.url.trim())
      .map((d: any) => ({ name: d.name.trim(), url: d.url.trim() }));
    await setDevices(cleaned);
    return NextResponse.json({ devices: cleaned });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}
