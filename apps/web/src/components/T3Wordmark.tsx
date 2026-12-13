import type { SVGProps } from "react";

export function T3Wordmark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="-16 -16 32 32" fill="none" stroke="currentColor" strokeWidth="2.7">
      {[0, 60, 120].map((angle) => (
        <ellipse key={angle} rx="6.2" ry="13.6" transform={`rotate(${angle})`} />
      ))}
    </svg>
  );
}
