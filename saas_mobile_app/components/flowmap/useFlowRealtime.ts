import { useEffect, useRef } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/utils/supabase/client';

/**
 * Realtime refresh for the Flow Map, like web TicketFlowMap: one postgres_changes
 * channel on public.tickets filtered to the property; any change triggers a refresh.
 * Web throttles to one fetch per 200 ms; this debounces (trailing, 300 ms) so a burst
 * of writes ends in exactly one refetch with the final state.
 */
export function useFlowRealtime(propertyId: string | undefined, onChange: () => void, debounceMs = 300) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!propertyId) return;
    const supabase = createClient();
    let channel: RealtimeChannel | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    try {
      channel = supabase
        .channel(`flow-${propertyId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'tickets', filter: `property_id=eq.${propertyId}` },
          () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
              timer = null;
              onChangeRef.current();
            }, debounceMs);
          }
        )
        .subscribe();
    } catch (err) {
      // Pull-to-refresh and the refresh button still work without realtime.
      console.warn('[FlowMap] Realtime subscribe failed:', err);
    }

    return () => {
      if (timer) clearTimeout(timer);
      if (channel) supabase.removeChannel(channel);
    };
  }, [propertyId, debounceMs]);
}

export default useFlowRealtime;
