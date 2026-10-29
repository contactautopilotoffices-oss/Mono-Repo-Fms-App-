import React from 'react';
import { StyleSheet } from 'react-native';
import AppSheet from '@/components/ui/AppSheet';

interface Props {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/**
 * Bottom sheet used by the Flow Map detail, history and move panels (web's slide-out drawers).
 * Now a thin wrapper over the shared AppSheet: backdrop fade + tap-outside, Android
 * back, swipe-down, safe area and a 44pt close button come from there.
 */
export function FlowSheet({ visible, onClose, title, subtitle, children, footer }: Props) {
  return (
    <AppSheet
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      maxHeight="88%"
      footer={footer}
      contentContainerStyle={styles.bodyContent}
    >
      {children}
    </AppSheet>
  );
}

export default FlowSheet;

const styles = StyleSheet.create({
  bodyContent: {
    paddingTop: 12,
    gap: 16,
  },
});
