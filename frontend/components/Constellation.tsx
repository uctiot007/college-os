"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { DashboardData, ViewMode } from "@/lib/types";

/**
 * Obsidian-style floating graph of the semester.
 *
 * Hubs (Coursework, Reminders, Hobbies, Calendar) orbit "you"; courses hang off Coursework,
 * pending assignments off their course, and so on. A small force simulation keeps everything
 * gently floating. The cursor works as a lens: whatever is under it grows and its neighbours
 * slide outward to make room (a fisheye). Hover highlights a node and its neighbours, drag moves
 * nodes, click opens the matching view.
 */

type Kind = "self" | "hub" | "course" | "assignment" | "reminder" | "hobby" | "event";

interface GNode {
  id: string;
  label: string;
  kind: Kind;
  view: ViewMode;
  r: number;
  hot: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  fixed?: boolean;
}

interface GLink {
  a: string;
  b: string;
}

export interface ConstellationProps {
  data: DashboardData | null;
  today: string;
  show: string[];
  labels: "smart" | "all" | "hover";
  motion: "full" | "reduced" | "off";
  greetingName: string;
  onOpen: (view: ViewMode) => void;
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

// Stable pseudo-random from a string, so layouts don't jump on every refresh.
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

export function buildGraph(
  data: DashboardData | null,
  today: string,
  show: string[],
  selfLabel: string
): { nodes: Omit<GNode, "x" | "y" | "vx" | "vy" | "phase">[]; links: GLink[] } {
  const nodes: Omit<GNode, "x" | "y" | "vx" | "vy" | "phase">[] = [];
  const links: GLink[] = [];
  const has = (k: string) => show.includes(k);
  const soon = addDays(today, 2);
  const horizon = addDays(today, 14);

  nodes.push({ id: "self", label: selfLabel, kind: "self", view: "overview", r: 13, hot: false });
  const hub = (id: string, label: string, view: ViewMode) => {
    nodes.push({ id, label, kind: "hub", view, r: 9, hot: false });
    links.push({ a: "self", b: id });
  };

  if (has("courses") || has("assignments")) hub("hub:coursework", "COURSEWORK", "coursework");
  if (has("reminders")) hub("hub:reminders", "REMINDERS", "reminders");
  if (has("hobbies")) hub("hub:hobbies", "HOBBIES", "hobbies");
  if (has("events")) hub("hub:calendar", "CALENDAR", "overview");

  const courseIds = new Set<string>();
  if (data && (has("courses") || has("assignments"))) {
    for (const c of data.courses.slice(0, 16)) {
      courseIds.add(c.id);
      nodes.push({ id: `course:${c.id}`, label: c.name, kind: "course", view: "coursework", r: 6.5, hot: false });
      links.push({ a: "hub:coursework", b: `course:${c.id}` });
    }
  }

  if (data && has("assignments")) {
    const pending = data.assignments.filter((a) => !a.is_submitted && a.is_upcoming).slice(0, 28);
    for (const a of pending) {
      const id = `asg:${a.course_id}:${a.id}`;
      const hot = Boolean(a.due_date && a.due_date <= soon);
      nodes.push({ id, label: a.title, kind: "assignment", view: "coursework", r: hot ? 5 : 3.6, hot });
      links.push({ a: courseIds.has(a.course_id) ? `course:${a.course_id}` : "hub:coursework", b: id });
    }
  }

  if (data && has("reminders")) {
    for (const r of data.reminders.filter((r) => !r.completed).slice(0, 16)) {
      const hot = r.priority === "urgent" || r.date <= today;
      nodes.push({ id: `rem:${r.id}`, label: r.title, kind: "reminder", view: "reminders", r: hot ? 4.6 : 3.4, hot });
      links.push({ a: "hub:reminders", b: `rem:${r.id}` });
    }
  }

  if (data && has("hobbies")) {
    for (const h of data.hobbies.filter((h) => h.status === "active").slice(0, 12)) {
      nodes.push({
        id: `hob:${h.id}`,
        label: `${h.name}${h.streak ? ` · ${h.streak}d` : ""}`,
        kind: "hobby",
        view: "hobbies",
        r: 3.6 + Math.min(3, h.streak / 4),
        hot: false,
      });
      links.push({ a: "hub:hobbies", b: `hob:${h.id}` });
    }
  }

  if (data && has("events")) {
    for (const e of data.events.filter((e) => e.date >= today && e.date <= horizon).slice(0, 14)) {
      const hot = e.category === "exam" && e.date <= soon;
      nodes.push({ id: `ev:${e.id}`, label: e.title, kind: "event", view: "overview", r: hot ? 4.8 : 3.4, hot });
      links.push({ a: "hub:calendar", b: `ev:${e.id}` });
    }
  }

  return { nodes, links };
}

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    fg: v("--cos-fg", "#d4be98"),
    muted: v("--cos-muted", "#9b8b70"),
    accent: v("--cos-accent", "#e78a4e"),
    bg: v("--cos-bg", "#141617"),
    // Canvas can't resolve CSS variables in `font`, so read the real family name.
    mono: getComputedStyle(document.body).getPropertyValue("--font-mono").trim() || "monospace",
  };
}

export function Constellation({ data, today, show, labels, motion, greetingName, onOpen }: ConstellationProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const nodesRef = useRef<GNode[]>([]);
  const linksRef = useRef<GLink[]>([]);
  const hoverRef = useRef<string | null>(null);
  const pointerRef = useRef<{ x: number; y: number; inside: boolean }>({ x: 0, y: 0, inside: false });
  const lensRef = useRef(0); // 0..1, eased so the lens grows and relaxes smoothly
  const projRef = useRef<Map<string, { x: number; y: number; z: number }>>(new Map());
  const dragRef = useRef<{ id: string; moved: boolean } | null>(null);
  const sizeRef = useRef({ w: 600, h: 400 });
  const [hoverLabel, setHoverLabel] = useState<{ text: string; x: number; y: number } | null>(null);

  const selfLabel = greetingName ? greetingName.toUpperCase() : "YOU";
  const graph = useMemo(() => buildGraph(data, today, show, selfLabel), [data, today, show, selfLabel]);

  // Merge new graph data with existing node positions so updates feel continuous.
  useEffect(() => {
    const prev = new Map(nodesRef.current.map((n) => [n.id, n]));
    const { w, h } = sizeRef.current;
    nodesRef.current = graph.nodes.map((n) => {
      const old = prev.get(n.id);
      if (old) return { ...old, ...n };
      const angle = hash(n.id) * Math.PI * 2;
      const dist = n.kind === "self" ? 0 : n.kind === "hub" ? 90 : 160 + hash(n.id + "d") * 60;
      return {
        ...n,
        x: w / 2 + Math.cos(angle) * dist,
        y: h / 2 + Math.sin(angle) * dist,
        vx: 0,
        vy: 0,
        phase: hash(n.id + "p") * Math.PI * 2,
      };
    });
    linksRef.current = graph.links;
  }, [graph]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let palette = readPalette();
    const mo = new MutationObserver(() => {
      palette = readPalette();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-cos-theme"] });

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      sizeRef.current = { w: rect.width, h: rect.height };
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    let raf = 0;
    let t = 0;
    let settleTicks = 0;

    const neighbours = (id: string) => {
      const set = new Set<string>([id]);
      for (const l of linksRef.current) {
        if (l.a === id) set.add(l.b);
        if (l.b === id) set.add(l.a);
      }
      return set;
    };

    const step = () => {
      const nodes = nodesRef.current;
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const { w, h } = sizeRef.current;
      const cx = w / 2;
      const cy = h / 2;
      const float = motion === "full" ? 0.018 : 0;

      // Repulsion (O(n^2) is fine for < 120 nodes).
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          let d2 = dx * dx + dy * dy;
          if (d2 < 0.01) {
            dx = 0.1;
            dy = 0.1;
            d2 = 0.02;
          }
          const f = 900 / d2;
          const d = Math.sqrt(d2);
          const fx = (dx / d) * f;
          const fy = (dy / d) * f;
          a.vx += fx;
          a.vy += fy;
          b.vx -= fx;
          b.vy -= fy;
        }
      }
      // Springs.
      for (const l of linksRef.current) {
        const a = byId.get(l.a);
        const b = byId.get(l.b);
        if (!a || !b) continue;
        const rest = a.kind === "self" ? Math.min(w, h) * 0.22 : b.kind === "assignment" ? 38 : 52;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.max(0.1, Math.sqrt(dx * dx + dy * dy));
        const k = 0.012 * (d - rest);
        const fx = (dx / d) * k;
        const fy = (dy / d) * k;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
      for (const n of nodes) {
        // Gravity to centre keeps the cluster in view.
        n.vx += (cx - n.x) * (n.kind === "self" ? 0.02 : 0.0016);
        n.vy += (cy - n.y) * (n.kind === "self" ? 0.02 : 0.0016);
        // Floating drift: tiny orbit per node so the graph never fully freezes.
        n.vx += Math.cos(t * 0.6 + n.phase) * float;
        n.vy += Math.sin(t * 0.5 + n.phase) * float;
        if (n.fixed) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx *= 0.86;
        n.vy *= 0.86;
        n.x += n.vx;
        n.y += n.vy;
        const pad = n.r + 4;
        n.x = Math.min(w - pad, Math.max(pad, n.x));
        n.y = Math.min(h - pad, Math.max(pad, n.y));
      }
    };

    // Fisheye lens (circular, after Sarkar & Brown): nodes inside the radius are pushed outward
    // and scaled up, smoothly reaching zero distortion at the edge, so nothing jumps.
    const project = (n: GNode, strength: number) => {
      const p = pointerRef.current;
      if (strength <= 0.001) return { x: n.x, y: n.y, z: 1 };
      const { w, h } = sizeRef.current;
      const R = Math.max(110, Math.min(w, h) * 0.42);
      const distortion = 2.8;
      const dx = n.x - p.x;
      const dy = n.y - p.y;
      const dd = Math.sqrt(dx * dx + dy * dy);
      if (dd >= R) return { x: n.x, y: n.y, z: 1 };
      const e = Math.exp(distortion);
      const k0 = (e / (e - 1)) * R;
      const k1 = distortion / R;
      const k = dd < 0.001 ? 1 + distortion : (k0 * (1 - Math.exp(-dd * k1))) / dd * 0.75 + 0.25;
      const kk = 1 + (k - 1) * strength;
      return { x: p.x + dx * kk, y: p.y + dy * kk, z: Math.min(3, kk) };
    };

    const draw = () => {
      const raw = nodesRef.current;
      const { w, h } = sizeRef.current;
      ctx.clearRect(0, 0, w, h);

      const target = pointerRef.current.inside && !dragRef.current ? 1 : 0;
      lensRef.current += (target - lensRef.current) * (motion === "off" ? 1 : 0.14);
      const strength = lensRef.current;
      const lensAttr = strength > 0.995 ? "1" : strength < 0.005 ? "0" : strength.toFixed(1);
      if (wrap.dataset.lens !== lensAttr) wrap.dataset.lens = lensAttr; // for tests and styling
      const proj = new Map<string, { x: number; y: number; z: number }>();
      for (const n of raw) proj.set(n.id, project(n, strength));
      projRef.current = proj;
      // Draw with lens positions and sizes; small nodes grow more so they become readable.
      const nodes = raw.map((n) => {
        const pr = proj.get(n.id)!;
        const grow = n.kind === "self" || n.kind === "hub" ? 0.6 : 1;
        return { ...n, x: pr.x, y: pr.y, r: n.r * (1 + (pr.z - 1) * grow), z: pr.z };
      });
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const hover = hoverRef.current;
      const lit = hover ? neighbours(hover) : null;

      // Links
      for (const l of linksRef.current) {
        const a = byId.get(l.a);
        const b = byId.get(l.b);
        if (!a || !b) continue;
        const on = !lit || (lit.has(a.id) && lit.has(b.id));
        ctx.strokeStyle = on && lit ? palette.accent : palette.fg;
        ctx.globalAlpha = lit ? (on ? 0.7 : 0.05) : 0.16;
        ctx.lineWidth = on && lit ? 1.2 : 0.8;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // Nodes
      for (const n of nodes) {
        const on = !lit || lit.has(n.id);
        ctx.globalAlpha = on ? 1 : 0.15;
        const pulse = n.hot && motion !== "off" ? 1 + 0.25 * Math.sin(t * 3 + n.phase) : 1;
        if (n.hot || n.id === hover) {
          // A thin inked ring, like a pen circling a date, instead of a glowing halo.
          ctx.strokeStyle = palette.accent;
          ctx.lineWidth = 1;
          ctx.globalAlpha = on ? 0.75 : 0.12;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r * 2.1 * pulse, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = on ? 1 : 0.15;
        }
        if (n.kind === "self" || n.kind === "hub") {
          // NothingOS-style ring with a dot inside.
          ctx.strokeStyle = n.kind === "self" ? palette.accent : palette.fg;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = n.kind === "self" ? palette.accent : palette.fg;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r * 0.32, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = n.hot ? palette.accent : n.kind === "course" ? palette.fg : palette.muted;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
          ctx.fill();
        }

        const showLabel =
          n.id === hover ||
          n.z > 1.9 ||
          (lit && lit.has(n.id) && n.kind !== "assignment") ||
          labels === "all" ||
          (labels === "smart" && (n.kind === "self" || n.kind === "hub" || n.kind === "course" || n.hot));
        if (showLabel) {
          ctx.globalAlpha = on ? (n.id === hover ? 1 : 0.85) : 0.15;
          ctx.fillStyle = n.kind === "hub" || n.kind === "self" ? palette.fg : palette.muted;
          const size = Math.round(10 * Math.min(1.5, Math.sqrt(n.z)));
          ctx.font =
            n.kind === "hub" || n.kind === "self"
              ? `600 ${size}px ${palette.mono}, monospace`
              : `${size}px ${palette.mono}, monospace`;
          ctx.textAlign = "center";
          ctx.fillText(truncate(n.label, n.id === hover ? 48 : n.z > 1.9 ? 30 : 22), n.x, n.y + n.r + size + 2);
        }
      }
      ctx.globalAlpha = 1;
    };

    const loop = () => {
      t += 1 / 60;
      if (motion !== "off" || settleTicks < 240 || dragRef.current) {
        step();
        settleTicks += 1;
      }
      draw();
      raf = window.requestAnimationFrame(loop);
    };
    raf = window.requestAnimationFrame(loop);

    const pick = (clientX: number, clientY: number): GNode | null => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      let best: GNode | null = null;
      let bestD = Infinity;
      for (const n of nodesRef.current) {
        const pr = projRef.current.get(n.id) ?? { x: n.x, y: n.y, z: 1 };
        const d = Math.hypot(pr.x - x, pr.y - y);
        if (d < Math.max(10, n.r * pr.z + 6) && d < bestD) {
          best = n;
          bestD = d;
        }
      }
      return best;
    };

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointerRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top, inside: true };
      if (dragRef.current) {
        const n = nodesRef.current.find((m) => m.id === dragRef.current!.id);
        if (n) {
          n.x = e.clientX - rect.left;
          n.y = e.clientY - rect.top;
          dragRef.current.moved = true;
        }
        return;
      }
      const n = pick(e.clientX, e.clientY);
      hoverRef.current = n ? n.id : null;
      canvas.style.cursor = n ? "pointer" : "default";
      const pr = n ? projRef.current.get(n.id) : null;
      const next = n && pr ? { text: n.label, x: Math.round(pr.x), y: Math.round(pr.y - n.r * pr.z - 10) } : null;
      // Re-render only when the label actually changes, not on every pointer event.
      setHoverLabel((prev) =>
        prev === next || (prev && next && prev.text === next.text && prev.x === next.x && prev.y === next.y) ? prev : next
      );
    };
    const onDown = (e: PointerEvent) => {
      const n = pick(e.clientX, e.clientY);
      if (!n) return;
      dragRef.current = { id: n.id, moved: false };
      n.fixed = true;
      canvas.setPointerCapture(e.pointerId);
    };
    const onUp = (e: PointerEvent) => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (!drag) return;
      const n = nodesRef.current.find((m) => m.id === drag.id);
      if (n) n.fixed = false;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      if (!drag.moved && n && n.kind !== "self") onOpen(n.view);
    };
    const onLeave = () => {
      pointerRef.current = { ...pointerRef.current, inside: false };
      hoverRef.current = null;
      setHoverLabel((prev) => (prev ? null : prev));
    };

    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointerleave", onLeave);

    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, [labels, motion, onOpen]);

  const counts = {
    nodes: graph.nodes.length,
    hot: graph.nodes.filter((n) => n.hot).length,
  };

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden" data-testid="constellation">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`Semester graph with ${counts.nodes} items, ${counts.hot} due soon. Click a node to open it.`}
      />
      {hoverLabel && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-full border border-cos-fg/20 bg-cos-surface px-2.5 py-1 font-mono-tech text-[10px] text-cos-fg"
          style={{ left: hoverLabel.x, top: hoverLabel.y }}
        >
          {truncate(hoverLabel.text, 60)}
        </div>
      )}
      {/* Keyboard / screen-reader access to the same destinations. */}
      <ul className="sr-only">
        {graph.nodes
          .filter((n) => n.kind === "hub")
          .map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => onOpen(n.view)}>
                Open {n.label.toLowerCase()}
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}
