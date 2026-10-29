/**
 * PageTransition — lightweight fade + small rise when its content mounts
 * (UI thread, Reanimated layout animation).
 *
 * NOT for whole screens: screens inside app/property/[propertyId] are pushed by
 * a native Stack (slide_from_right + swipe-back), so wrapping a screen would
 * double-animate. Use it for content that swaps INSIDE a screen — tab bodies,
 * segmented views, a list replacing its skeleton. Give it a `key` that changes
 * with the content so the new content animates in.
 *
 * Props: children, style?, offset? (8 px rise), duration? (220 ms), disabled?
 *
 * Usage:
 *   import PageTransition from '@/components/ui/PageTransition';
 *   <PageTransition key={activeTab}>{activeTab === 'open' ? <OpenList/> : <ClosedList/>}</PageTransition>
 */
import React from 'react';
import { StyleSheet, StyleProp, ViewStyle } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

interface PageTransitionProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  offset?: number;
  duration?: number;
  disabled?: boolean;
}

export default function PageTransition({ children, style, offset = 8, duration = 220, disabled }: PageTransitionProps) {
  const entering = disabled
    ? undefined
    : FadeInDown.duration(duration).withInitialValues({ opacity: 0, transform: [{ translateY: offset }] });
  return (
    <Animated.View entering={entering} style={[styles.container, style]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
