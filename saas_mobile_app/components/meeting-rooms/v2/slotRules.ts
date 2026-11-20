/**
 * Slot availability for the meeting-room booking screens. Same rules as web RoomCard
 * (saas_one frontend/components/meeting-rooms/RoomCard.tsx) and the previous mobile MeetingRoomCard:
 *  - a booking is one admin-defined slot (meeting_room_slots); no multi-slot, no custom time (owner, 2026-11-20);
 *  - on today, slots that have ended are PAST;
 *  - a slot partly overlapped by bookings offers its largest free segment of at least 30 minutes (PARTIAL).
 */
import type { MeetingRoomSlot } from '@/services/meetingRoomService';

export type SlotState =
  | { type: 'PAST' | 'BOOKED' }
  | { type: 'AVAILABLE' | 'PARTIAL'; start: string; end: string };

export const toMins = (t: string) => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
};

const toTime = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}:00`;

export const formatLocalDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** "15:00:00" → "3:00 PM" */
export function time12(t: string, withAmPm = true): string {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  const s = `${h % 12 || 12}:${String(m || 0).padStart(2, '0')}`;
  return withAmPm ? `${s} ${h >= 12 ? 'PM' : 'AM'}` : s;
}

export function slotAvailability(
  slot: Pick<MeetingRoomSlot, 'start_time' | 'end_time'>,
  bookings: { start_time: string; end_time: string }[],
  isToday: boolean,
  nowMins: number,
): SlotState {
  const s = toMins(slot.start_time);
  const e = toMins(slot.end_time);
  if (isToday && e <= nowMins) return { type: 'PAST' };

  let free = [{ start: s, end: e }];
  for (const b of bookings) {
    const bs = toMins(b.start_time);
    const be = toMins(b.end_time);
    if (!(bs < e && be > s)) continue;
    const next: { start: number; end: number }[] = [];
    for (const seg of free) {
      if (be <= seg.start || bs >= seg.end) next.push(seg);
      else {
        if (bs > seg.start) next.push({ start: seg.start, end: bs });
        if (be < seg.end) next.push({ start: be, end: seg.end });
      }
    }
    free = next;
  }
  free = free.filter((seg) => seg.end - seg.start >= 30);
  if (free.length === 0) return { type: 'BOOKED' };
  if (free.length === 1 && free[0].start === s && free[0].end === e) return { type: 'AVAILABLE', start: slot.start_time, end: slot.end_time };
  free.sort((a, b) => b.end - b.start - (a.end - a.start));
  return { type: 'PARTIAL', start: toTime(free[0].start), end: toTime(free[0].end) };
}

export type RoomTodayStatus = { label: string; tone: 'free' | 'partial' | 'busy' | 'full' };

/** Card chip for today: In use now · Fully booked today · Partly booked · Available now. */
export function roomTodayStatus(
  bookings: { start_time: string; end_time: string }[],
  slots: MeetingRoomSlot[],
  nowMins: number,
): RoomTodayStatus {
  const inUse = bookings.some((b) => toMins(b.start_time) <= nowMins && toMins(b.end_time) > nowMins);
  if (inUse) return { label: 'In use now', tone: 'busy' };
  if (slots.length > 0) {
    const open = slots.map((sl) => slotAvailability(sl, bookings, true, nowMins)).filter((x) => x.type === 'AVAILABLE' || x.type === 'PARTIAL');
    if (open.length === 0) return { label: bookings.length ? 'Fully booked today' : 'No slots left today', tone: 'full' };
  }
  if (bookings.length > 0) return { label: 'Partly booked', tone: 'partial' };
  return { label: 'Available now', tone: 'free' };
}

/** Durations in hours, e.g. 1, 1.5. */
export const hoursBetween = (start: string, end: string) => Math.max(0, (toMins(end) - toMins(start)) / 60);

export function hoursLabel(h: number): string {
  const whole = Math.floor(h);
  const mins = Math.round((h - whole) * 60);
  if (whole === 0) return `${mins}m`;
  return mins ? `${whole}h ${mins}m` : `${whole}h`;
}

/** Route errors sometimes arrive as "Server error 402: {"error":"…"}"; keep only the message. */
export function cleanBookingError(raw: string): string {
  try {
    const i = raw.indexOf('{');
    if (i !== -1) {
      const parsed = JSON.parse(raw.substring(i));
      if (parsed?.error) return String(parsed.error);
    }
  } catch {
    // not JSON
  }
  return raw;
}
