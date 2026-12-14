/**
 * Large-text support with a ceiling (production audit 2026-12-14).
 *
 * Text follows the phone's Accessibility → Font size setting, but never grows past MAX_SCALE of its
 * designed size, so a tenant with large text gets bigger, readable text without buttons, tiles and the
 * bottom bar clipping. This is the usual production approach (iOS Dynamic Type / Android font scale with
 * a cap) instead of switching scaling off, which app stores' accessibility reviews flag.
 *
 * How: React 19 ignores `defaultProps` on function components (the old version of this file set
 * defaultProps and therefore did nothing — text scaled without any limit). `react-native` exposes
 * Text / TextInput through configurable getters, and compiled imports read `_reactNative.Text` at render
 * time, so swapping the getter for a thin wrapper gives every Text in the app (and in libraries) the cap.
 * A screen can still pass its own `maxFontSizeMultiplier` (or `allowFontScaling={false}` for fixed
 * graphics like a calendar date chip); props passed in win over the default.
 */
import React from 'react';

export const MAX_TEXT_SCALE = 1.3;
export const MAX_INPUT_SCALE = 1.2;

function capped(Orig: any, max: number, name: string) {
  const Wrapped: any = (props: any) =>
    React.createElement(Orig, props?.maxFontSizeMultiplier == null ? { ...props, maxFontSizeMultiplier: max } : props);
  // Keep statics libraries rely on (e.g. TextInput.State.currentlyFocusedInput()).
  for (const key of Object.getOwnPropertyNames(Orig)) {
    if (['length', 'name', 'prototype', 'caller', 'arguments'].includes(key)) continue;
    try {
      Object.defineProperty(Wrapped, key, Object.getOwnPropertyDescriptor(Orig, key)!);
    } catch {
      // read-only static: skip
    }
  }
  Wrapped.displayName = name;
  Wrapped.__fontCapped = true;
  return Wrapped;
}

export function configureGlobalFontScaling() {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const RN = require('react-native');
    const text = RN.Text;
    const input = RN.TextInput;
    if (text?.__fontCapped) return;
    const T = capped(text, MAX_TEXT_SCALE, 'Text');
    const TI = capped(input, MAX_INPUT_SCALE, 'TextInput');
    Object.defineProperty(RN, 'Text', { configurable: true, enumerable: true, get: () => T });
    Object.defineProperty(RN, 'TextInput', { configurable: true, enumerable: true, get: () => TI });
  } catch (err) {
    console.warn('[FontScaling] could not cap font scaling:', err);
  }
}

// Run as soon as this module is imported (app/_layout imports it before any screen renders).
configureGlobalFontScaling();
