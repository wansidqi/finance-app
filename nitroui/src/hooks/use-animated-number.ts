import { useEffect, useRef, useState } from "react";
import { useMotionValue, useMotionValueEvent } from "nitro-motion/react";
import { duration, easeOut } from "../constants/motion";

/**
 * Tweens a numeric figure to its target value (mobile's RollingFigure roll,
 * rebuilt as a value tween): the MotionValue eases from the current value
 * to `value` over duration.focal, and the formatted text updates per frame.
 * Starts from 0 on mount (mobile rolls in), retargets smoothly when the
 * value changes mid-flight, and snaps instantly when `animate` is false or
 * the value is not finite (masked/placeholder amounts stay static).
 *
 * This replaces the per-digit odometer columns, which crushed/clipped into
 * dots on device for wide figures (see verdict-figure.tsx port notes); a
 * single tweened Text node cannot degrade that way.
 */
export function useAnimatedNumber(value: number, format: (n: number) => string, animate = true): string {
  const enabled = animate && Number.isFinite(value);
  const initial = enabled ? 0 : Number.isFinite(value) ? value : 0;
  const mv = useMotionValue(initial);
  const formatRef = useRef(format);
  formatRef.current = format;
  const [text, setText] = useState(() => formatRef.current(initial));

  useMotionValueEvent(mv, "change", (v) => {
    setText(formatRef.current(v));
  });

  useEffect(() => {
    if (!enabled) {
      mv.set(Number.isFinite(value) ? value : 0);
      setText(formatRef.current(Number.isFinite(value) ? value : 0));
      return;
    }
    const controls = mv.animateTo(value, { durationMs: duration.focal, easing: easeOut });
    return () => {
      controls.stop();
    };
  }, [value, enabled, mv]);

  return text;
}
