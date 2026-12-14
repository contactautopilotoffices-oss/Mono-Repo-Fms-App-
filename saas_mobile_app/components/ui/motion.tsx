/**
 * Small loading animations shared by screens (owner 2026-12-14: "add animations so users will not get bored
 * while loading").
 *
 *  - <CountUp value={12} />   number that counts up from 0 (or from its last value) when it arrives / changes
 *  - <BusySweep busy label /> a light band sweeping across a button while it saves, instead of a spinner
 *  - useFillIn(delayMs)       0→1 shared value for one-time "fill" entrances (progress dots, rings)
 */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type StyleProp, type TextStyle, type TextProps } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

/**
 * Counts from the previous value (0 the first time) to `value` over `duration` ms. Non-numeric text
 * (e.g. "7h", "–") is shown as is, except a leading number which is animated ("7h" counts 0h → 7h).
 */
export function CountUp({
  value,
  duration = 700,
  style,
  ...rest
}: { value: number | string; duration?: number; style?: StyleProp<TextStyle> } & Omit<TextProps, 'children'>) {
  const str = String(value);
  const m = /^(\d+(?:\.\d+)?)(.*)$/.exec(str);
  const target = m ? Number(m[1]) : NaN;
  const suffix = m ? m[2] : '';
  const decimals = m && m[1].includes('.') ? m[1].split('.')[1].length : 0;
  const [shown, setShown] = useState(Number.isFinite(target) ? 0 : NaN);
  const from = useRef(0);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    if (!Number.isFinite(target)) return undefined;
    const start = Date.now();
    const a = from.current;
    if (a === target) {
      setShown(target);
      return undefined;
    }
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / duration);
      const v = a + (target - a) * easeOut(t);
      setShown(v);
      if (t < 1) raf.current = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
      from.current = target;
    };
  }, [target, duration]);

  const text = Number.isFinite(target) ? `${(Number.isFinite(shown) ? shown : target).toFixed(decimals)}${suffix}` : str;
  return (
    <Text style={style} {...rest}>
      {text}
    </Text>
  );
}

/** A soft light band sweeping across its parent (a button) while `busy`. Parent needs overflow: 'hidden'. */
export function BusySweep({ busy, color = 'rgba(255,255,255,0.28)' }: { busy: boolean; color?: string }) {
  const x = useSharedValue(-1);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (busy) {
      x.value = -1;
      x.value = withRepeat(withTiming(1.2, { duration: 1050, easing: Easing.inOut(Easing.cubic) }), -1, false);
    } else {
      cancelAnimation(x);
      x.value = -1;
    }
    return () => cancelAnimation(x);
  }, [busy, x]);
  const band = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * w }] }));
  if (!busy) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, width: '45%', backgroundColor: color, borderRadius: 999 }, band]} />
    </View>
  );
}

/** One-time 0→1 progress for entrance fills; restarts when `key` changes. */
export function useFillIn(delayMs = 0, duration = 650, key?: unknown) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = 0;
    p.value = withDelay(delayMs, withTiming(1, { duration, easing: Easing.out(Easing.cubic) }));
  }, [delayMs, duration, key, p]);
  return p;
}

/** Cycles through short status lines (fades between them) while something works, e.g. the AI reading text. */
export function RotatingText({ lines, every = 1100, style }: { lines: string[]; every?: number; style?: StyleProp<TextStyle> }) {
  const [i, setI] = useState(0);
  const o = useSharedValue(1);
  useEffect(() => {
    const t = setInterval(() => {
      o.value = withTiming(0, { duration: 160 }, (done) => {
        if (done) o.value = withTiming(1, { duration: 220 });
      });
      setTimeout(() => setI((n) => (n + 1) % lines.length), 160);
    }, every);
    return () => clearInterval(t);
  }, [every, lines.length, o]);
  const fade = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.Text style={[style, fade]}>{lines[i % lines.length]}</Animated.Text>;
}

/** Gentle breathing (scale + opacity) for a logo or icon while waiting. */
export function Pulse({ children, active = true, style }: { children: React.ReactNode; active?: boolean; style?: any }) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (active) p.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true);
    else {
      cancelAnimation(p);
      p.value = withTiming(1, { duration: 150 }); // settle fully visible
    }
    return () => cancelAnimation(p);
  }, [active, p]);
  const a = useAnimatedStyle(() => ({ opacity: 0.55 + 0.45 * p.value, transform: [{ scale: 0.94 + 0.06 * p.value }] }));
  return <Animated.View style={[style, a]}>{children}</Animated.View>;
}

/** Thin track with a band sliding along it: "working, no exact % known" (uploads). */
export function SweepLine({ color = '#708F96', track = 'rgba(112,143,150,0.18)', height = 4 }: { color?: string; track?: string; height?: number }) {
  return (
    <View style={{ height, borderRadius: height, backgroundColor: track, overflow: 'hidden', alignSelf: 'stretch' }}>
      <BusySweep busy color={color} />
    </View>
  );
}

/** Slow up-and-down drift for an empty-state icon, so an empty list looks finished rather than broken. */
// Owner 2026-12-14: "make the icon float a bit more visible" — 8 px each way (was 4), a touch of tilt.
export function Float({ children, distance = 8, style }: { children: React.ReactNode; distance?: number; style?: any }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(p);
  }, [p]);
  const a = useAnimatedStyle(() => ({
    transform: [{ translateY: (p.value - 0.5) * 2 * distance }, { rotate: `${(p.value - 0.5) * 6}deg` }],
  }));
  return <Animated.View style={[style, a]}>{children}</Animated.View>;
}
