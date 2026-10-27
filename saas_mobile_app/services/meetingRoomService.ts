import { serverApi } from '@/lib/serverApi';
import { getCurrentUserId } from '@/utils/api/mobileApi';

// serverApi surfaces non-2xx responses as "Server error <status>: <body>"; pull out the route's `error` text.
function routeErrorMessage(error: { message: string }): string {
  const match = /^Server error \d+: ([\s\S]*)$/.exec(error.message);
  if (match) {
    try {
      const body = JSON.parse(match[1]);
      if (body?.error) return String(body.error);
    } catch {
      // body was not JSON; fall through to the raw message
    }
  }
  return error.message;
}

// ---------------------------------------------------------------------------
// Types (aligned with mobileApi.ts for drop-in replacement)
// ---------------------------------------------------------------------------

export interface MeetingRoom {
  id: string;
  property_id: string;
  name: string;
  photo_url?: string;
  location?: string;
  capacity: number;
  size?: number;
  amenities?: string[];
  status: string;
  created_by?: string;
  created_at: string;
}

export interface MeetingRoomBooking {
  id: string;
  meeting_room_id: string;
  property_id: string;
  user_id: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  status: string;
  comment?: string | null;
  attendee_email?: string | null;
  company_id?: string;
  organization_id?: string;
  created_at: string;
  meeting_room?: { name: string; photo_url?: string; location?: string };
  tenant?: { full_name: string; email: string };
}

export interface MeetingRoomCredit {
  id: string;
  property_id: string;
  user_id?: string;
  company_id?: string;
  assigned_by?: string;
  monthly_hours: number;
  remaining_hours: number;
  last_reset_at: string;
  next_reset_at: string;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Meeting Room Service — routes through saas_mobile_server
// ---------------------------------------------------------------------------

export async function getMeetingRooms(propertyId: string, status?: string): Promise<{ rooms?: MeetingRoom[]; error?: string }> {
  try {
    const filters: any[] = [
      { op: 'eq', column: 'property_id', value: propertyId },
    ];
    if (status) filters.push({ op: 'eq', column: 'status', value: status });

    const { data, error } = await serverApi.query<MeetingRoom[]>({
      table: 'meeting_rooms',
      action: 'select',
      select: '*',
      filters,
      orders: [{ column: 'created_at', ascending: false }],
    });

    if (error) throw new Error(error.message);
    return { rooms: (data ?? []) as MeetingRoom[] };
  } catch (err: any) {
    return { error: err.message };
  }
}

export async function getMeetingRoomBookings(propertyId: string, status?: string, userId?: string): Promise<{ bookings?: MeetingRoomBooking[]; canViewAll?: boolean; error?: string }> {
  try {
    // The route applies web's visibility rule: only property/ops/org super admins and master admins get
    // every booking; everyone else gets only their own. userId narrows an admin's list to one user.
    const params = new URLSearchParams({ propertyId });
    if (status) params.set('status', status);
    if (userId) params.set('tenantId', userId);

    const { data, error } = await serverApi.get<{ bookings?: MeetingRoomBooking[]; canViewAll?: boolean }>(
      `/api/meeting-room-bookings?${params.toString()}`
    );

    if (error) throw new Error(routeErrorMessage(error));
    return { bookings: (data?.bookings ?? []) as MeetingRoomBooking[], canViewAll: !!data?.canViewAll };
  } catch (err: any) {
    return { error: err.message };
  }
}

export async function getMeetingRoomBookingsByDate(propertyId: string, date: string): Promise<{ bookings?: MeetingRoomBooking[]; error?: string }> {
  try {
    // Availability only: the route returns each active room with its confirmed bookings' times (no booker data), like web.
    const params = new URLSearchParams({ propertyId, date });
    const { data, error } = await serverApi.get<{ rooms?: Array<{ id: string; bookings?: any[] }> }>(
      `/api/meeting-rooms/available?${params.toString()}`
    );

    if (error) throw new Error(routeErrorMessage(error));
    const bookings = (data?.rooms ?? []).flatMap((room) =>
      (room.bookings ?? []).map((b: any) => ({ ...b, meeting_room_id: b.meeting_room_id ?? room.id }))
    );
    return { bookings: bookings as MeetingRoomBooking[] };
  } catch (err: any) {
    return { error: err.message };
  }
}

export interface MeetingRoomSlot {
  id: string;
  start_time: string;
  end_time: string;
}

export async function getMeetingRoomSlotsApi(): Promise<{ slots?: MeetingRoomSlot[]; error?: string }> {
  try {
    const { data, error } = await serverApi.query<MeetingRoomSlot[]>({
      table: 'meeting_room_slots',
      action: 'select',
      select: '*',
      orders: [{ column: 'start_time', ascending: true }],
    });

    if (error) throw new Error(error.message);
    return { slots: (data ?? []) as MeetingRoomSlot[] };
  } catch (err: any) {
    return { error: err.message };
  }
}

export async function getMeetingRoomCredits(propertyId: string): Promise<{ credit?: MeetingRoomCredit | null; company?: any | null; error?: string }> {
  try {
    const userId = await getCurrentUserId();

    let creditData: MeetingRoomCredit | null = null;
    let companyData: any | null = null;

    if (userId) {
      // Check if user belongs to a company
      const { data: companyMember } = await serverApi.query<any>({
        table: 'company_members',
        action: 'select',
        select: 'company_id',
        filters: [{ op: 'eq', column: 'user_id', value: userId }],
        maybeSingle: true,
      });

      const filters: any[] = [
        { op: 'eq', column: 'property_id', value: propertyId },
      ];

      if (companyMember?.company_id) {
        filters.push({ op: 'eq', column: 'company_id', value: companyMember.company_id });
      } else {
        filters.push({ op: 'eq', column: 'user_id', value: userId });
      }

      const { data: credit } = await serverApi.query<MeetingRoomCredit>({
        table: 'meeting_room_credits',
        action: 'select',
        select: '*',
        filters,
        maybeSingle: true,
      });

      if (credit) {
        creditData = credit as MeetingRoomCredit;

        // Fetch associated company if credit has company_id
        if ((credit as any).company_id) {
          const { data: company } = await serverApi.query<any>({
            table: 'companies',
            action: 'select',
            select: '*',
            filters: [{ op: 'eq', column: 'id', value: (credit as any).company_id }],
            maybeSingle: true,
          });
          companyData = company ?? null;
        }
      }
    }

    return { credit: creditData, company: companyData };
  } catch (err: any) {
    return { error: err.message };
  }
}

export interface CreateBookingInput {
  meetingRoomId: string;
  propertyId: string;
  date: string;
  startTime: string;
  endTime: string;
  comment?: string;
  attendeeEmail?: string;
}

export async function createMeetingRoomBooking(input: CreateBookingInput): Promise<{ success?: boolean; booking?: MeetingRoomBooking; error?: string }> {
  try {
    const userId = await getCurrentUserId();
    if (!userId) throw new Error('Not authenticated');

    const result = await serverApi.post<any>('/api/meeting-room-bookings', {
      meetingRoomId: input.meetingRoomId,
      propertyId: input.propertyId,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      comment: input.comment,
      attendeeEmail: input.attendeeEmail?.trim() || undefined,
    });

    if (result.error) throw new Error(routeErrorMessage(result.error));
    return { success: true, booking: result.data?.booking || result.data };
  } catch (err: any) {
    return { error: err.message };
  }
}

export async function cancelMeetingRoomBookingApi(bookingId: string): Promise<{ success?: boolean; error?: string }> {
  try {
    // Route refunds credits, logs the activity and notifies property admins, like web.
    const { error } = await serverApi.patch(`/api/meeting-room-bookings/${bookingId}`, { status: 'cancelled' });

    if (error) throw new Error(routeErrorMessage(error));
    return { success: true };
  } catch (err: any) {
    return { error: err.message };
  }
}

export interface CreateMeetingRoomInput {
  name: string;
  propertyId: string;
  location?: string;
  capacity: number;
  size?: number;
  amenities?: string[];
  photo_url?: string;
  status?: string;
}

export async function createMeetingRoomApi(input: CreateMeetingRoomInput): Promise<{ success?: boolean; room?: MeetingRoom; error?: string }> {
  try {
    const { data, error } = await serverApi.post<{ room?: MeetingRoom }>('/api/meeting-rooms', {
      name: input.name,
      propertyId: input.propertyId,
      location: input.location ?? null,
      capacity: input.capacity,
      size: input.size ?? null,
      amenities: input.amenities ?? [],
      photo_url: input.photo_url ?? null,
      status: input.status ?? 'active',
    });

    if (error) throw new Error(routeErrorMessage(error));
    return { success: true, room: data?.room as MeetingRoom };
  } catch (err: any) {
    return { error: err.message };
  }
}

export async function updateMeetingRoomApi(id: string, input: Partial<CreateMeetingRoomInput>): Promise<{ success?: boolean; room?: MeetingRoom; error?: string }> {
  try {
    const updatePayload: Record<string, any> = {};
    if (input.name !== undefined) updatePayload.name = input.name;
    if (input.location !== undefined) updatePayload.location = input.location;
    if (input.capacity !== undefined) updatePayload.capacity = input.capacity;
    if (input.size !== undefined) updatePayload.size = input.size;
    if (input.amenities !== undefined) updatePayload.amenities = input.amenities;
    if (input.photo_url !== undefined) updatePayload.photo_url = input.photo_url;
    if (input.status !== undefined) updatePayload.status = input.status;
    if (input.propertyId !== undefined) updatePayload.propertyId = input.propertyId;

    const { data, error } = await serverApi.patch<{ room?: MeetingRoom }>(`/api/meeting-rooms/${id}`, updatePayload);

    if (error) throw new Error(routeErrorMessage(error));
    return { success: true, room: data?.room as MeetingRoom };
  } catch (err: any) {
    return { error: err.message };
  }
}

export async function deleteMeetingRoomApi(id: string): Promise<{ success?: boolean; error?: string }> {
  try {
    // Soft delete: the route sets status to 'inactive'.
    const { error } = await serverApi.delete(`/api/meeting-rooms/${id}`);

    if (error) throw new Error(routeErrorMessage(error));
    return { success: true };
  } catch (err: any) {
    return { error: err.message };
  }
}

export async function uploadMeetingRoomPhoto(photoUri: string): Promise<{ success?: boolean; url?: string; error?: string }> {
  try {
    const filename = photoUri.split('/').pop() || 'photo.jpg';
    const match = /\.(\w+)$/.exec(filename);
    const ext = match ? match[1] : 'jpg';
    const type = `image/${ext}`;

    const fileRes = await fetch(photoUri);
    const blob = await fileRes.blob();
    const path = `${Date.now()}.${ext}`;

    const { error: uploadError } = await serverApi.uploadFile('meeting-rooms', path, blob, type);

    if (uploadError) throw new Error(uploadError.message);

    const { data: urlData } = await serverApi.getPublicUrl('meeting-rooms', path);

    return { success: true, url: urlData?.publicUrl ?? '' };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

// ---------------------------------------------------------------------------
// Additional admin helpers
// ---------------------------------------------------------------------------

export async function updateMeetingRoomCreditsApi(payload: any): Promise<{ success?: boolean; credit?: any; error?: string }> {
  try {
    // Route keeps quota/balance consistent, resets the cycle and writes meeting_room_credit_log, like web.
    const { data, error } = await serverApi.post<{ credit?: any }>('/api/meeting-room-credits', {
      propertyId: payload.propertyId ?? payload.property_id,
      userId: payload.userId ?? payload.user_id,
      companyId: payload.companyId ?? payload.company_id,
      monthlyHours: payload.monthlyHours ?? payload.monthly_hours,
      remainingHours: payload.remainingHours ?? payload.remaining_hours,
    });

    if (error) throw new Error(routeErrorMessage(error));
    return { success: true, credit: data?.credit ?? null };
  } catch (err: any) {
    return { error: err.message };
  }
}

export async function getCompaniesWithCreditsApi(propertyId: string): Promise<{ companies?: any[]; error?: string }> {
  try {
    // Route joins each company's credits and members (web CompanyKanban reads the same shape).
    const { data, error } = await serverApi.get<{ companies?: any[] }>(
      `/api/companies?propertyId=${encodeURIComponent(propertyId)}`
    );

    if (error) throw new Error(routeErrorMessage(error));
    const companies = [...(data?.companies ?? [])].sort((a: any, b: any) =>
      String(a?.name ?? '').localeCompare(String(b?.name ?? ''))
    );
    return { companies };
  } catch (err: any) {
    return { error: err.message };
  }
}
