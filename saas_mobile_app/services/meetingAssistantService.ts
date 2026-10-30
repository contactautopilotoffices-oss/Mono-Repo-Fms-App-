import { serverApi } from '@/lib/serverApi';

export type MeetingSpace = 'tech' | 'hr' | 'admin';
export type MeetingStatus = 'recording' | 'uploaded' | 'transcribing' | 'extracting' | 'ready' | 'failed' | 'discarded';

export interface MeetingPerson {
  id: string;
  name: string;
  department: string | null;
}

export interface MeetingListItem {
  id: string;
  title: string;
  meetingDate: string;
  status: MeetingStatus;
  error: string | null;
  confidential: boolean;
  durationSeconds: number | null;
  createdAt: string;
  createdByName: string;
  mine: boolean;
  peopleCount: number;
  tasks: { total: number; sent: number };
}

export interface TranscriptLine {
  speaker: string | null;
  start: number;
  end: number;
  text: string;
}

export interface MeetingDetail {
  id: string;
  title: string;
  meetingDate: string;
  status: MeetingStatus;
  error: string | null;
  confidential: boolean;
  durationSeconds: number | null;
  mine: boolean;
  createdAt: string;
  attendees: Array<{ id: string; name: string }>;
  extraNames: string[];
  transcript: TranscriptLine[];
  summary: {
    summary: string;
    notes: Array<{ topic: string; points: string[] }>;
    decisions: string[];
    openQuestions: string[];
  } | null;
  provider: string | null;
  canRetry: boolean;
  notesSentAt: string | null;
  notesSentCount: number | null;
}

export interface MeetingTask {
  id: string;
  title: string;
  note: string | null;
  ownerName: string | null;
  ownerUserIds: string[];
  ownerNames: string[];
  dueDate: string | null;
  dueTime: string | null;
  quote: string | null;
  quoteAtSeconds: number | null;
  quoteFound: boolean | null;
  source: 'ai' | 'manual';
  status: 'draft' | 'sending' | 'sent' | 'deleted';
  sentAt: string | null;
  error: string | null;
}

export interface MeetingDetailResponse {
  meeting: MeetingDetail;
  tasks: MeetingTask[];
  people: MeetingPerson[];
  me: { name: string; department: string };
}

export interface CreateMeetingInput {
  title: string;
  attendeeIds: string[];
  extraNames: string[];
  confidential: boolean;
}

export interface UploadUrlResponse {
  bucket: string;
  path: string;
  token: string;
  contentType: string;
}

export const meetingAssistantService = {
  async list(space: MeetingSpace = 'tech'): Promise<{ meetings: MeetingListItem[]; people: MeetingPerson[] }> {
    const res = await serverApi.get<{ success?: boolean; meetings: MeetingListItem[]; people: MeetingPerson[] }>(
      `/api/task-manager/meetings?space=${space}`
    );
    if (!res.data) throw new Error(res.error?.message || 'Failed to load meetings');
    return {
      meetings: res.data.meetings || [],
      people: res.data.people || [],
    };
  },

  async get(id: string, space: MeetingSpace = 'tech'): Promise<MeetingDetailResponse> {
    const res = await serverApi.get<{ success?: boolean } & MeetingDetailResponse>(
      `/api/task-manager/meetings/${encodeURIComponent(id)}?space=${space}`
    );
    if (!res.data) throw new Error(res.error?.message || 'Failed to load meeting details');
    return res.data;
  },

  async create(input: CreateMeetingInput, space: MeetingSpace = 'tech'): Promise<{ id: string }> {
    const res = await serverApi.post<{ success?: boolean; id: string }>(
      `/api/task-manager/meetings?space=${space}`,
      input
    );
    if (!res.data?.id) throw new Error(res.error?.message || 'Failed to create meeting');
    return { id: res.data.id };
  },

  async startSegment(id: string, space: MeetingSpace = 'tech'): Promise<{ segment: number }> {
    const res = await serverApi.post<{ success?: boolean; segment: number }>(
      `/api/task-manager/meetings/${encodeURIComponent(id)}?space=${space}`,
      { action: 'start_segment' }
    );
    if (res.data?.segment === undefined) throw new Error(res.error?.message || 'Failed to start segment');
    return { segment: res.data.segment };
  },

  async uploadUrl(
    id: string,
    segment: number,
    seq: number,
    mimeType: string,
    space: MeetingSpace = 'tech'
  ): Promise<UploadUrlResponse> {
    const res = await serverApi.post<{ success?: boolean } & UploadUrlResponse>(
      `/api/task-manager/meetings/${encodeURIComponent(id)}?space=${space}`,
      { action: 'upload_url', segment, seq, mimeType }
    );
    if (!res.data?.token) throw new Error(res.error?.message || 'Failed to get upload link');
    return res.data;
  },

  async finish(id: string, space: MeetingSpace = 'tech'): Promise<{ ok: boolean }> {
    const res = await serverApi.post<{ success?: boolean; ok: boolean }>(
      `/api/task-manager/meetings/${encodeURIComponent(id)}?space=${space}`,
      { action: 'finish' }
    );
    if (!res.data?.ok) throw new Error(res.error?.message || 'Failed to finish meeting recording');
    return { ok: true };
  },

  async resetRecording(id: string, space: MeetingSpace = 'tech'): Promise<{ ok: boolean }> {
    const res = await serverApi.post<{ success?: boolean; ok: boolean }>(
      `/api/task-manager/meetings/${encodeURIComponent(id)}?space=${space}`,
      { action: 'reset_recording' }
    );
    if (!res.data?.ok) throw new Error(res.error?.message || 'Failed to reset recording');
    return { ok: true };
  },

  async discard(id: string, space: MeetingSpace = 'tech'): Promise<{ ok: boolean }> {
    const res = await serverApi.post<{ success?: boolean; ok: boolean }>(
      `/api/task-manager/meetings/${encodeURIComponent(id)}?space=${space}`,
      { action: 'discard' }
    );
    if (!res.data?.ok) throw new Error(res.error?.message || 'Failed to delete meeting');
    return { ok: true };
  },

  async retry(id: string, space: MeetingSpace = 'tech'): Promise<{ ok: boolean }> {
    const res = await serverApi.post<{ success?: boolean; ok: boolean }>(
      `/api/task-manager/meetings/${encodeURIComponent(id)}?space=${space}`,
      { action: 'retry' }
    );
    if (!res.data?.ok) throw new Error(res.error?.message || 'Failed to retry processing');
    return { ok: true };
  },

  async rename(id: string, title: string, space: MeetingSpace = 'tech'): Promise<{ title: string }> {
    const res = await serverApi.post<{ success?: boolean; title: string }>(
      `/api/task-manager/meetings/${encodeURIComponent(id)}?space=${space}`,
      { action: 'rename', title }
    );
    if (!res.data?.title) throw new Error(res.error?.message || 'Failed to rename meeting');
    return { title: res.data.title };
  },

  async sendNotes(id: string, space: MeetingSpace = 'tech'): Promise<{ sent: number; failed: number; noPhone: number }> {
    const res = await serverApi.post<{ success?: boolean; sent: number; failed: number; noPhone: number }>(
      `/api/task-manager/meetings/${encodeURIComponent(id)}?space=${space}`,
      { action: 'send_notes' }
    );
    if (!res.data) throw new Error(res.error?.message || 'Failed to send WhatsApp notes');
    return {
      sent: res.data.sent ?? 0,
      failed: res.data.failed ?? 0,
      noPhone: res.data.noPhone ?? 0,
    };
  },

  async updateTask(
    meetingId: string,
    task: {
      taskId: string;
      title?: string;
      note?: string;
      ownerUserIds?: string[];
      dueDate?: string | null;
      dueTime?: string | null;
    },
    space: MeetingSpace = 'tech'
  ): Promise<{ ok: boolean }> {
    const res = await serverApi.post<{ success?: boolean; ok: boolean }>(
      `/api/task-manager/meetings/${encodeURIComponent(meetingId)}?space=${space}`,
      { action: 'update_task', ...task }
    );
    if (!res.data?.ok) throw new Error(res.error?.message || 'Failed to update task');
    return { ok: true };
  },

  async addTask(
    meetingId: string,
    task: {
      title: string;
      note?: string;
      ownerUserIds?: string[];
      dueDate?: string | null;
      dueTime?: string | null;
    },
    space: MeetingSpace = 'tech'
  ): Promise<{ id: string }> {
    const res = await serverApi.post<{ success?: boolean; id: string }>(
      `/api/task-manager/meetings/${encodeURIComponent(meetingId)}?space=${space}`,
      { action: 'add_task', ...task }
    );
    if (!res.data?.id) throw new Error(res.error?.message || 'Failed to add task');
    return { id: res.data.id };
  },

  async deleteTask(meetingId: string, taskId: string, space: MeetingSpace = 'tech'): Promise<{ ok: boolean }> {
    const res = await serverApi.post<{ success?: boolean; ok: boolean }>(
      `/api/task-manager/meetings/${encodeURIComponent(meetingId)}?space=${space}`,
      { action: 'delete_task', taskId }
    );
    if (!res.data?.ok) throw new Error(res.error?.message || 'Failed to delete task');
    return { ok: true };
  },

  async sendTasks(
    meetingId: string,
    taskIds: string[],
    sendAs: 'autopilot' | 'me' = 'autopilot',
    space: MeetingSpace = 'tech'
  ): Promise<{ sent: Array<{ id: string; name: string }>; skipped: Array<{ id: string; title: string; why: string }> }> {
    const res = await serverApi.post<{
      success?: boolean;
      sent: Array<{ id: string; name: string }>;
      skipped: Array<{ id: string; title: string; why: string }>;
    }>(`/api/task-manager/meetings/${encodeURIComponent(meetingId)}?space=${space}`, {
      action: 'send',
      taskIds,
      sendAs,
    });
    if (!res.data) throw new Error(res.error?.message || 'Failed to send tasks');
    return {
      sent: res.data.sent || [],
      skipped: res.data.skipped || [],
    };
  },
};
