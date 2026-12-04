"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";

// --- Fire alarm sound (mimics the sketch buzzer: 3000 Hz, 100 ms on every 200 ms) ---
let audioCtx: AudioContext | null = null;
function ensureAudio(): AudioContext | null {
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}
function beepAt(t: number) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "square";
  osc.frequency.value = 3000;
  gain.gain.setValueAtTime(0.12, t);
  gain.gain.linearRampToValueAtTime(0.001, t + 0.09);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.1);
}
let fireTimer: ReturnType<typeof setInterval> | null = null;
let nextBeepTime = 0;
// Schedules ~10 s of beeps ahead of the audio clock; background timers throttle to
// ~1 Hz but a 10 s buffer means beeping continues with the window unfocused.
function startAlarm() {
  const ctx = ensureAudio();
  if (!ctx || fireTimer) return;
  nextBeepTime = ctx.currentTime + 0.05;
  const scheduleChunk = () => {
    const c = ensureAudio();
    if (!c) return;
    const until = c.currentTime + 10;
    while (nextBeepTime < until) {
      beepAt(nextBeepTime);
      nextBeepTime += 0.2;
    }
  };
  scheduleChunk();
  fireTimer = setInterval(scheduleChunk, 3000);
}
function stopAlarm() {
  if (fireTimer) clearInterval(fireTimer);
  fireTimer = null;
  nextBeepTime = 0;
}
function sendNotification() {
  if (!("Notification" in window)) return;
  if (Notification.permission === "granted") {
    new Notification("🔥 Fire detected", {
      body: "Fire alarm triggered",
      tag: "fire-alarm",
      requireInteraction: true,
      silent: false,
    });
  } else if (Notification.permission === "default") {
    Notification.requestPermission();
  }
}

interface Port { path: string; manufacturer?: string; serialNumber?: string }
interface Reading {
  temp: number;
  gas: number;
  gasStatus: "CLEAN_AIR" | "LOW_GAS" | "MEDIUM_GAS" | "HIGH_GAS" | "VERY_HIGH_GAS";
  fire: boolean;
  fireTrigger: boolean;
  timestamp: string;
}
type GasStatus = Reading["gasStatus"];
interface Device { name: string; url: string }

const GAS_LABELS: Record<GasStatus, { label: string; color: string; bg: string; bar: string }> = {
  CLEAN_AIR: { label: "Clean air", color: "text-emerald-400", bg: "bg-emerald-500/10 border-emerald-500/30", bar: "bg-emerald-500" },
  LOW_GAS: { label: "Low gas", color: "text-lime-400", bg: "bg-lime-500/10 border-lime-500/30", bar: "bg-lime-500" },
  MEDIUM_GAS: { label: "Medium gas", color: "text-yellow-400", bg: "bg-yellow-500/10 border-yellow-500/30", bar: "bg-yellow-500" },
  HIGH_GAS: { label: "High gas", color: "text-orange-400", bg: "bg-orange-500/10 border-orange-500/30", bar: "bg-orange-500" },
  VERY_HIGH_GAS: { label: "Very high gas", color: "text-red-400", bg: "bg-red-500/10 border-red-500/30", bar: "bg-red-500" },
};

const PORT_STORAGE_KEY = "arduino-port";

export default function Dashboard() {
  const [ports, setPorts] = useState<Port[]>([]);
  const [port, setPort] = useState<string>("");
  const [reading, setReading] = useState<Reading | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Reading[]>([]);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const firePrevRef = useRef(false);

  // Settings drawer
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [devices, setDevices] = useState<Device[]>([]);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (settingsOpen) refreshDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsOpen]);

  const refreshDevices = async () => {
    try {
      const res = await fetch("/api/devices", { cache: "no-store" });
      const data = await res.json();
      setDevices(data.devices ?? []);
    } catch {
      setDevices([]);
    }
  };

  const saveDevices = async (next: Device[]) => {
    setSaveError(null);
    try {
      const res = await fetch("/api/devices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ devices: next }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? `Save failed (${res.status})`);
      }
      const data = await res.json();
      setDevices(data.devices ?? next);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Save failed");
    }
  };

  const updateDevice = (index: number, patch: Partial<Device>) => {
    const next = devices.map((d, i) => (i === index ? { ...d, ...patch } : d));
    setDevices(next);
    saveDevices(next);
  };

  const removeDevice = (index: number) => {
    const next = devices.filter((_, i) => i !== index);
    saveDevices(next);
  };

  const addDevice = () => {
    const name = newName.trim();
    const url = newUrl.trim();
    if (!name || !url) return;
    const next = [...devices, { name, url }];
    setNewName("");
    setNewUrl("");
    saveDevices(next);
  };

  useEffect(() => {
    const saved = localStorage.getItem(PORT_STORAGE_KEY);
    if (saved) setPort(saved);
    refreshPorts();
  }, []);

  const refreshPorts = async () => {
    try {
      const res = await fetch("/api/ports", { cache: "no-store" });
      const data = await res.json();
      setPorts(data.ports ?? []);
      if (!port && data.ports?.length) {
        setPort(data.ports[0].path);
      }
    } catch {
      setPorts([]);
    }
  };

  const selectPort = (p: string) => {
    setPort(p);
    localStorage.setItem(PORT_STORAGE_KEY, p);
    setReading(null);
    setHistory([]);
    setConnected(false);
    setError(null);
  };

  const poll = useCallback(async () => {
    if (!port) return;
    try {
      const res = await fetch(`/api/data?port=${encodeURIComponent(port)}`, { cache: "no-store" });
      const data = await res.json();
      if (data.state?.connected) {
        setConnected(true);
        setError(null);
        if (data.reading) {
          setReading(data.reading);
          setHistory((h) => [...h.slice(-9), data.reading]);
        }
      } else {
        setConnected(false);
        setError(data.state?.error ?? "Not connected");
      }
    } catch (e) {
      setConnected(false);
      setError(e instanceof Error ? e.message : "Poll failed");
    }
  }, [port]);

  useEffect(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (!port) return;
    poll();
    pollRef.current = setInterval(poll, 500);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [poll, port]);

  // Auto-refresh port list every 5s
  useEffect(() => {
    const id = setInterval(refreshPorts, 5000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tempLabel = reading ? (reading.temp <= -200 ? "--" : `${Math.round(reading.temp)}°C`) : "--";
  const tempHot = reading ? reading.temp >= 45 : false;
  const gas = reading ? reading.gas : null;
  const gasWarmingUp = gas === 0 ? true : false;
  const gasStatus: GasStatus = reading?.gasStatus ?? "CLEAN_AIR";
  const gasLabel = GAS_LABELS[gasStatus];
  const gasPercent = (g: number) => (g / 1023) * 100;
  const flame = (reading?.fire && !reading?.fireTrigger) ?? false;
  const fire = reading?.fireTrigger ?? false;

  // First user gesture: unlock audio + ask for notification permission
  useEffect(() => {
    const unlock = () => {
      ensureAudio();
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
    };
    document.addEventListener("pointerdown", unlock, { once: true });
    document.addEventListener("keydown", unlock, { once: true });
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, []);

  // Fire alarm: notify once per trigger + loop beeping while active
  useEffect(() => {
    if (fire) {
      if (!firePrevRef.current) {
        sendNotification();
      }
      firePrevRef.current = true;
      startAlarm();
      return () => stopAlarm();
    }
    firePrevRef.current = false;
    stopAlarm();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fire]);

  const tempColor = tempHot ? "text-red-400" : "text-black";

  return (
    <main className="min-h-screen bg-white text-[#d2232a] p-6">
      <div className="max-w-6xl mx-auto">
        <header className="flex flex-wrap items-center justify-between gap-4 mb-6 p-3 rounded-2xl shadow-md">
          <div className="flex items-center gap-4">
            <Image
              className=""
              src="/ECU_logo.png"
              alt="ECU logo"
              width={128}
              height={0}
              priority
            />
            <h1 className="text-2xl font-bold tracking-tight text-left">Smart Lab Safety System</h1>
          </div>
          <div className="flex items-center gap-3 not-md:grid not-md:grid-cols-4">
            <select
              value={port}
              onChange={(e) => selectPort(e.target.value)}
              className="bg-white border border-slate-700 rounded-lg px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-sky-500 hover:bg-[#e9edf1] transition cursor-pointer not-md:col-span-2"
            >
              <option value="">— select port —</option>
              {ports.map((p) => (
                <option key={p.path} value={p.path}>
                  {p.path}{p.manufacturer ? ` · ${p.manufacturer}` : ""}
                </option>
              ))}
            </select>
            <button
              onClick={refreshPorts}
              className="px-3 py-2 text-sm rounded-lg border border-slate-700 bg-white hover:bg-[#e9edf1] transition cursor-pointer"
              title="Refresh port list"
            >
              ↻
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              className="px-3 py-2 text-sm rounded-lg border border-slate-700 bg-white hover:bg-[#e9edf1] transition cursor-pointer"
              title="Notification devices"
            >
              ⚙
            </button>
            <span
              className={`inline-flex items-center gap-2 text-xs px-3 py-2 rounded-full border not-md:col-span-4 ${
                connected
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                  : "border-slate-700 bg-white text-slate-600"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${connected ? "bg-emerald-400 animate-pulse" : "bg-slate-500"}`} />
              {connected ? "Connected" : "Disconnected"}
            </span>
          </div>
        </header>

        {error && (
          <div className="mb-4 text-sm text-amber-800 bg-amber-500/10 border border-amber-500/30 rounded-lg px-4 py-2">
            {error}
          </div>
        )}

        {fire && (
          <div className="mb-6 text-center font-bold text-lg tracking-widest uppercase text-red-800 bg-red-600/30 border-2 border-red-500/60 rounded-xl px-6 py-4 animate-pulse">
            🔥 Fire detected
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Temperature */}
          <section className="rounded-2xl border border-slate-800 bg-white p-5 shadow-md">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs uppercase tracking-widest text-slate-400">Temperature</h2>
            </div>
            <div className={`text-5xl font-mono font-bold ${tempColor}`}>{tempLabel}</div>
            <div className="mt-3 h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all ${tempHot ? "bg-red-500" : "bg-sky-500"}`}
                style={{ width: reading ? `${Math.min(100, Math.max(0, (reading.temp / 60) * 100))}%` : "0%" }}
              />
            </div>
            <p className="mt-2 text-xs text-slate-500">{tempHot ? "Above 45°C threshold" : "Below 45°C threshold"}</p>
          </section>

          {/* Gas */}
          <section className={`rounded-2xl border p-5 shadow-md ${gasWarmingUp ? `bg-yellow-500/10 border-yellow-500/30` : gasLabel.bg}`}>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs uppercase tracking-widest text-slate-400">Gas concentration</h2>
            </div>
            <div className={`text-4xl font-bold ${gasWarmingUp ? `text-yellow-400` : gasLabel.color}`}>{gasWarmingUp ? `Warming Up` : gas != null ? gasLabel.label : "N/A"}</div>
            <div className="mt-3 flex items-end gap-3">
              <div className="font-mono text-3xl text-black">{gas != null ? `${gasPercent(gas).toFixed(1)}%` : "--"}</div>
            </div>
            <div className="mt-3 h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className={`h-full transition-all ${gasLabel.bar}`} style={{ width: gas != null ? `${(gas / 1023) * 100}%` : "0%" }} />
            </div>
          </section>

          {/* Fire */}
          <section className={`rounded-2xl border p-5 shadow-md ${fire ? "border-red-500/60 bg-red-500/10" : flame ? "border-orange-500/60 bg-orange-500/10" : "border-slate-800 bg-white"}`}>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs uppercase tracking-widest text-slate-400">Fire status</h2>
            </div>
            <div className={`text-4xl font-bold ${fire ? "text-red-400" : flame ? "text-orange-400" : "text-emerald-400"}`}>
              {fire ? "FIRE" : flame ? "FLAME" : "SAFE"}
            </div>
            <p className="mt-4 text-sm text-slate-400">
              {fire ? "Fire detected — alarm active" : flame ? "Flame detected" : "No fire detected"}
            </p>
            {reading && (
              <p className="mt-2 text-[11px] text-slate-500 font-mono">{new Date(reading.timestamp).toLocaleTimeString()}</p>
            )}
          </section>
        </div>

        {/* History */}
        <section className="mt-6 rounded-2xl bg-white/60 p-5 border border-slate-800 shadow-md">
          <h2 className="text-xs uppercase tracking-widest text-black mb-3">Recent readings (last {history.length})</h2>
          {history.length === 0 ? (
            <p className="text-sm text-black">No data yet — waiting for Arduino to send serial output...</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm font-mono">
                <thead>
                  <tr className="text-left text-black border-b border-slate-800">
                    <th className="py-2 px-2">Time</th>
                    <th className="py-2 px-2">Temp</th>
                    <th className="py-2 px-2">Gas</th>
                    <th className="py-2 px-2">Gas status</th>
                    <th className="py-2 px-2">Fire</th>
                  </tr>
                </thead>
                <tbody>
                  {[...history].reverse().map((r, i) => (
                    <tr key={i} className="border-b border-slate-800/50 last:border-0">
                      <td className="py-1.5 px-2 text-slate-400">{new Date(r.timestamp).toLocaleTimeString()}</td>
                      <td className={`py-1.5 px-2 ${r.temp >= 45 ? "text-red-400" : "text-slate-800"}`}>{Math.round(r.temp)} °C</td>
                      <td className="py-1.5 px-2 text-slate-800">{gasPercent(r.gas).toFixed(1)}%</td>
                      <td className={`py-1.5 px-2 ${GAS_LABELS[r.gasStatus].color}`}>{GAS_LABELS[r.gasStatus].label}</td>
                      <td className={`py-1.5 px-2 ${r.fireTrigger ? "text-red-400 font-bold" : r.fire ? "text-orange-400" : "text-emerald-400"}`}>{r.fireTrigger ? "FIRE" : r.fire ? "FLAME" : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Settings drawer */}
        {settingsOpen && (
          <div className="fixed inset-0 z-50">
            <div className="absolute inset-0 bg-black/40" onClick={() => setSettingsOpen(false)} />
            <div className="absolute right-0 top-0 h-full w-full max-w-md bg-white text-black shadow-2xl flex flex-col">
              <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
                <h2 className="text-lg font-bold">Notification devices</h2>
                <button
                  onClick={() => setSettingsOpen(false)}
                  className="text-2xl leading-none px-2 py-1 hover:bg-slate-100 rounded-lg cursor-pointer"
                  title="Close"
                >
                  ×
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
                {devices.length === 0 && (
                  <p className="text-sm text-slate-500">No devices configured yet.</p>
                )}
                {devices.map((d, i) => (
                  <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        value={d.name}
                        onChange={(e) => updateDevice(i, { name: e.target.value })}
                        className="flex-1 bg-transparent border border-slate-200 rounded-lg px-2 py-1.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500"
                        placeholder="Device name"
                      />
                      <button
                        onClick={() => removeDevice(i)}
                        className="px-2 py-1.5 rounded-lg border border-red-300 text-red-500 hover:bg-red-50 cursor-pointer"
                        title="Remove"
                      >
                        🗑
                      </button>
                    </div>
                    <input
                      value={d.url}
                      onChange={(e) => updateDevice(i, { url: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                      placeholder="https://ntfy.sh/<topic>"
                    />
                  </div>
                ))}

                <div className="rounded-xl border border-dashed border-slate-300 p-3 space-y-2">
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                    placeholder="Device name (e.g. Phone)"
                  />
                  <input
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addDevice()}
                    className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                    placeholder="https://ntfy.sh/<topic>"
                  />
                  <button
                    onClick={addDevice}
                    disabled={!newName.trim() || !newUrl.trim()}
                    className="w-full px-3 py-2 rounded-lg bg-[#d2232a] text-white text-sm font-semibold disabled:opacity-40 hover:bg-[#b01d25] transition cursor-pointer"
                  >
                    + Add device
                  </button>
                </div>

                {saveError && <p className="text-sm text-red-500">{saveError}</p>}

                <p className="text-xs text-slate-500 leading-relaxed">
                  Each device is an <strong>ntfy</strong> POST endpoint — the phone (ntfy app subscribed to
                  the topic) gets a notification when the fire alarm triggers. URL format:
                  <br />
                  <code className="bg-slate-100 px-1.5 py-0.5 rounded">https://ntfy.sh/&lt;topic&gt;</code>
                  <br />
                  Saved to <code className="bg-slate-100 px-1.5 py-0.5 rounded">data/devices.json</code>.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
