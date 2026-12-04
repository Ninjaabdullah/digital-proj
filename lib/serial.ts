import { SerialPort } from "serialport";
import { ReadlineParser } from "@serialport/parser-readline";
import { sendFireAlert, sendGasAlert, sendTempAlert, gasAlertActive, tempAlertActive } from "./alerts";

export interface Reading {
  temp: number;         // °C
  gas: number;          // raw ADC value 0-1023
  gasStatus: "CLEAN_AIR" | "LOW_GAS" | "MEDIUM_GAS" | "HIGH_GAS" | "VERY_HIGH_GAS";
  fire: boolean;        // true = flame detected
  fireTrigger: boolean; // true = fire alarm triggered
  timestamp: string;    // ISO
}

export type PortState =
  | { connected: false; port: string; error?: string }
  | { connected: true; port: string };

export function gasStatusFor(gas: number): Reading["gasStatus"] {
  if (gas < 150) return "CLEAN_AIR";
  if (gas < 300) return "LOW_GAS";
  if (gas < 600) return "MEDIUM_GAS";
  if (gas < 1000) return "HIGH_GAS";
  return "VERY_HIGH_GAS";
}

export function parseReading(line: string): Reading | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  const tempMatch = trimmed.match(/Temp:\s*(-?\d+(?:\.\d+)?)/i);
  const gasMatch = trimmed.match(/Gas:\s*(\d+(?:\.\d+)?)/i);
  const fireMatch = trimmed.match(/Fire:\s*([01])/i);
  const fireTriggerMatch = trimmed.match(/FireTrigger:\s*([01])/i);
  if (!tempMatch && !gasMatch && !fireMatch) return null;
  const temp = tempMatch ? parseFloat(tempMatch[1]) : NaN;
  const gas = gasMatch ? parseFloat(gasMatch[1]) : NaN;
  const fire = fireMatch ? fireMatch[1] === "1" : false;
  const fireTrigger = fireTriggerMatch ? fireTriggerMatch[1] === "1" : false;
  if (Number.isNaN(temp) && Number.isNaN(gas)) return null;
  return {
    temp: Number.isNaN(temp) ? -273.15 : temp,
    gas: Number.isNaN(gas) ? 0 : gas,
    gasStatus: gasStatusFor(Number.isNaN(gas) ? 0 : gas),
    fire,
    fireTrigger,
    timestamp: new Date().toISOString(),
  };
}

interface Session {
  port: SerialPort;
  latest: Reading | null;
  error: string | null;
  fireTrigger: boolean;
  gasHigh: boolean;
  tempHigh: boolean;
}

const globalState = globalThis as unknown as {
  __serialSession?: Session;
  __serialSessionPort?: string;
};

export async function listPorts(): Promise<{ path: string; manufacturer?: string; serialNumber?: string }[]> {
  const ports = await SerialPort.list();
  return ports.map((p) => ({
    path: p.path,
    manufacturer: p.manufacturer,
    serialNumber: p.serialNumber,
  }));
}

function closeCurrent() {
  const s = globalState.__serialSession;
  if (!s) return;
  try {
    s.port.close();
  } catch {
    /* ignore */
  }
  globalState.__serialSession = undefined;
  globalState.__serialSessionPort = undefined;
}

export function getReading(portPath: string): { state: PortState; reading: Reading | null } {
  if (globalState.__serialSessionPort === portPath && globalState.__serialSession) {
    return {
      state: { connected: true, port: portPath },
      reading: globalState.__serialSession.latest,
    };
  }
  // (Re)open
  closeCurrent();

  try {
    const port = new SerialPort({ path: portPath, baudRate: 9600, dataBits: 8, stopBits: 1, parity: "none" });
    const session: Session = { port, latest: null, error: null, fireTrigger: false, gasHigh: false, tempHigh: false };
    globalState.__serialSession = session;
    globalState.__serialSessionPort = portPath;

    port.on("open", () => {
      const parser = port.pipe(new ReadlineParser({ delimiter: "\r\n" }));
      parser.on("data", (line: string) => {
        const r = parseReading(line);
        if (r) {
          const wasFire = session.fireTrigger;
          session.fireTrigger = r.fireTrigger;
          if (r.fireTrigger && !wasFire) sendFireAlert(r).catch(() => {});

          const wasGas = session.gasHigh;
          const gasNow = gasAlertActive(r);
          session.gasHigh = gasNow;
          if (gasNow && !wasGas) sendGasAlert(r).catch(() => {});

          const wasTemp = session.tempHigh;
          const tempNow = tempAlertActive(r);
          session.tempHigh = tempNow;
          if (tempNow && !wasTemp) sendTempAlert(r).catch(() => {});

          session.latest = r;
          session.error = null;
        }
      });
      // Also handle \n-only lines
      const parser2 = port.pipe(new ReadlineParser({ delimiter: "\n" }));
      parser2.on("data", (line: string) => {
        const r = parseReading(line);
        if (r) {
          const wasFire = session.fireTrigger;
          session.fireTrigger = r.fireTrigger;
          if (r.fireTrigger && !wasFire) sendFireAlert(r).catch(() => {});

          const wasGas = session.gasHigh;
          const gasNow = gasAlertActive(r);
          session.gasHigh = gasNow;
          if (gasNow && !wasGas) sendGasAlert(r).catch(() => {});

          const wasTemp = session.tempHigh;
          const tempNow = tempAlertActive(r);
          session.tempHigh = tempNow;
          if (tempNow && !wasTemp) sendTempAlert(r).catch(() => {});

          session.latest = r;
          session.error = null;
        }
      });
    });
    port.on("error", (err) => {
      session.error = err.message;
    });
    port.on("close", () => {
      if (globalState.__serialSession === session) {
        globalState.__serialSession = undefined;
        globalState.__serialSessionPort = undefined;
      }
    });

    return { state: { connected: true, port: portPath }, reading: null };
  } catch (err) {
    return {
      state: { connected: false, port: portPath, error: err instanceof Error ? err.message : String(err) },
      reading: null,
    };
  }
}

export function disconnect(portPath?: string) {
  if (!portPath || globalState.__serialSessionPort === portPath) {
    closeCurrent();
  }
}
