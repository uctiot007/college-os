"use client";

import React, { useRef } from "react";

interface TiltCardProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  enabled: boolean;
  maxTilt?: number;
}

/** A button that leans toward the pointer, giving flat cards a sense of depth. */
export function TiltCard({ enabled, maxTilt = 5, className = "", style, children, ...rest }: TiltCardProps) {
  const ref = useRef<HTMLButtonElement | null>(null);

  const onMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!enabled || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    ref.current.style.transform = `perspective(700px) rotateX(${(-py * maxTilt).toFixed(2)}deg) rotateY(${(px * maxTilt).toFixed(2)}deg) translateZ(0)`;
  };

  const onLeave = () => {
    if (ref.current) ref.current.style.transform = "";
  };

  return (
    <button
      ref={ref}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className={`cos-tilt ${className}`}
      style={style}
      {...rest}
    >
      {children}
    </button>
  );
}
