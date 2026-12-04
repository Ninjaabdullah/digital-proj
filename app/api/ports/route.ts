import { NextResponse } from "next/server";
import { listPorts } from "@/lib/serial";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const ports = await listPorts();
    return NextResponse.json({ ports });
  } catch (err) {
    return NextResponse.json(
      { ports: [], error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
