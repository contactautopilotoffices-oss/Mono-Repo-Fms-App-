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
