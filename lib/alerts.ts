import { readFile, writeFile, rename, mkdir } from "fs/promises";
import path from "path";
import notifier from "node-notifier";
import type { Reading } from "./serial";

export interface Device {
  name: string;
  url: string;
}

const DATA_FILE = path.join(process.cwd(), "data", "devices.json");

export async function getDevices(): Promise<Device[]> {
  try {
    const raw = await readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((d) => d && typeof d.name === "string" && typeof d.url === "string");
    }
    return [];
  } catch {
    return [];
  }
}

export async function setDevices(devices: Device[]): Promise<void> {
  const dir = path.dirname(DATA_FILE);
  await mkdir(dir, { recursive: true });
  const tmp = DATA_FILE + ".tmp";
  await writeFile(tmp, JSON.stringify(devices, null, 2), "utf8");
  await rename(tmp, DATA_FILE);
}

const GAS_LABELS: Record<Reading["gasStatus"], string> = {
  CLEAN_AIR: "Clean air",
  LOW_GAS: "Low gas",
  MEDIUM_GAS: "Medium gas",
  HIGH_GAS: "High gas",
  VERY_HIGH_GAS: "Very high gas",
};

const GAS_ALERT_STATUSES: Reading["gasStatus"][] = ["MEDIUM_GAS", "HIGH_GAS", "VERY_HIGH_GAS"];

export function gasAlertActive(reading: Reading): boolean {
  return GAS_ALERT_STATUSES.includes(reading.gasStatus);
}

export function tempAlertActive(reading: Reading): boolean {
  return reading.temp > 45;
}

async function dispatchAlert(title: string, msg: string, tag: string): Promise<{ sent: string[]; failed: string[] }> {
  // Windows toast (works whether or not the browser tab is open)
  try {
    notifier.notify({ title, message: msg, urgency: "critical", sound: true } as any, () => {});
  } catch {}

  // Phones / other devices over LAN/Internet
  const devices = await getDevices();
  const sent: string[] = [];
  const failed: string[] = [];
  for (const d of devices) {
    try {
      // ntfy Title header must be ByteString (ASCII) — strip emojis
      const headerTitle = title.replace(/[^\x20-\x7E]/g, "").trim() || "Alert";
      const res = await fetch(d.url, {
        method: "POST",
        headers: {
          "Title": headerTitle,
          "Priority": "urgent",
          "Tags": tag,
          "Content-Type": "text/plain; charset=utf-8",
        },
        body: msg,
      });
      if (res.ok) sent.push(d.name);
      else failed.push(d.name);
    } catch {
      failed.push(d.name);
    }
  }
  return { sent, failed };
}

export async function sendFireAlert(reading: Reading): Promise<{ sent: string[]; failed: string[] }> {
  const title = "🔥 Fire detected";
  const msg = `Fire alarm triggered — ${Math.round(reading.temp)} °C · gas ${((reading.gas / 1023) * 100).toFixed(1)}%`;
  return dispatchAlert(title, msg, "fire");
}

export async function sendGasAlert(reading: Reading): Promise<{ sent: string[]; failed: string[] }> {
  const title = "⚠ Gas concentration high";
  const pct = ((reading.gas / 1023) * 100).toFixed(1);
  const msg = `${GAS_LABELS[reading.gasStatus]} — ${pct}% · ${Math.round(reading.temp)} °C`;
  return dispatchAlert(title, msg, "warning");
}

export async function sendTempAlert(reading: Reading): Promise<{ sent: string[]; failed: string[] }> {
  const title = "⚠ Temperature high";
  const msg = `Temperature above 45 °C — ${Math.round(reading.temp)} °C`;
  return dispatchAlert(title, msg, "warning");
}
