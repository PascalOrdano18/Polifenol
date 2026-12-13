import { useLayoutEffect, useRef } from "react";
import type { Node } from "./factory";

const { sin, cos, PI } = Math;

function surface(shape: number, u: number, v: number) {
  const wave = sin(3 * u + v * 2);
  const ring = (radius: number, height: number) =>
    [radius * cos(u), radius * sin(u), height] as const;
  const sphere = (radius: number) => ring(radius * cos(v), radius * sin(v));
  switch (shape) {
    case 0:
      return sphere(0.87 + 0.09 * sin(5 * v + 3 * u));
    case 1:
      return ring(0.64 + 0.22 * cos(v) + 0.14 * cos(4 * u + v), 0.32 * sin(v) + 0.18 * sin(4 * u));
    case 2:
      return sphere(0.84 + 0.08 * wave + 0.06 * cos(6 * u) * cos(v));
    case 3:
      return ring(0.57 + 0.29 * cos(v) + 0.12 * sin(3 * u), 0.35 * sin(v) + 0.32 * cos(3 * u));
    case 4:
      return ring(0.59 + 0.25 * cos(v) + 0.095 * wave, 0.34 * sin(v) + 0.29 * cos(3 * u + v));
    case 5:
      return sphere(0.82 + 0.12 * cos(6 * u + 2 * v) * cos(v) + 0.05 * cos(5 * v));
    case 6:
      return ring(0.57 + 0.29 * cos(v) + 0.09 * sin(2 * u), 0.29 * sin(v) + 0.3 * sin(2 * u));
    case 7:
      return ring(0.6 + 0.26 * cos(v) + 0.09 * sin(5 * u), 0.32 * sin(v) + 0.23 * cos(5 * u + v));
    default:
      return sphere(0.82 + 0.13 * sin(5 * v + 2 * u) * cos(v));
  }
}

const textures = new Map<string, HTMLCanvasElement>();

function texture(shape: number, color: string) {
  const key = shape + color;
  const cached = textures.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  const size = 480;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(size / 2, size / 2);
  ctx.globalCompositeOperation = "lighter";
  const angle = [0.6, 0.63, -0.56, 0.82, 0.67, 0.52, 0.81, 0.56, -0.7][shape] ?? 0;
  ctx.rotate(shape * 1.8);
  const sphere = [0, 2, 5, 8].includes(shape);
  const lines = shape === 4 ? 104 : 76;
  const dots = shape === 4 ? 210 : 160;
  for (let i = 0; i < lines; i++) {
    for (let j = 0; j < dots; j++) {
      const u = (2 * PI * (j + 0.18 * i)) / dots;
      const v = (i / lines - 0.5) * PI * (sphere ? 1 : 2);
      const [x, y, z] = surface(shape, u, v);
      const depth = y * sin(angle) + z * cos(angle);
      const py = y * cos(angle) - z * sin(angle);
      const light = (depth + 1) * 0.5;
      const glint = (sin(i * 47 + j * 173) * 0.5 + 0.5) ** 10;
      const radius = 0.68 + 0.85 * light + glint * 1.25;
      ctx.fillStyle = j % 29 === 0 ? "#dafcff" : color;
      ctx.globalAlpha = Math.min(
        1,
        (0.12 + 0.63 * light ** 2 + 0.34 * glint) * (i % 6 === 0 ? 1.55 : 1),
      );
      ctx.beginPath();
      ctx.arc(237 * x, 237 * py, radius, 0, 2 * PI);
      ctx.fill();
    }
  }
  textures.set(key, canvas);
  return canvas;
}

export function Orb({ node, size }: { node: Node; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { shape, color } = node;
  useLayoutEffect(() => {
    const context = ref.current?.getContext("2d");
    context?.clearRect(0, 0, 480, 480);
    context?.drawImage(texture(shape, color), 0, 0);
  }, [shape, color]);
  return (
    <canvas
      aria-hidden
      ref={ref}
      width={480}
      height={480}
      className="pointer-events-none shrink-0"
      style={{ width: size, height: size, filter: `drop-shadow(0 0 ${size / 13}px ${color}55)` }}
    />
  );
}
