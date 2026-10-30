import { NextRequest, NextResponse } from 'next/server';
import { requireMeetingSpace } from '../_lib/meetingGuard';
import { meetingFail } from '../_lib/meetingFail';
import { MeetingService } from '@/lib/task-manager/meetings/MeetingService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    const guard = await requireMeetingSpace(request);
    if (!guard.ok) return guard.response;
    try {
        const [meetings, people] = await Promise.all([MeetingService.list(guard.userId, guard.space), MeetingService.people()]);
        return NextResponse.json({ success: true, meetings, people });
    } catch (err) {
        return meetingFail(err, 'MeetingsAPI');
    }
}

export async function POST(request: NextRequest) {
    const guard = await requireMeetingSpace(request);
    if (!guard.ok) return guard.response;
    try {
        const body = (await request.json().catch(() => null)) ?? {};
        const result = await MeetingService.create(guard.userId, {
            title: body.title, attendeeIds: body.attendeeIds, extraNames: body.extraNames, confidential: body.confidential,
        }, guard.space);
        return NextResponse.json({ success: true, ...result });
    } catch (err) {
        return meetingFail(err, 'MeetingsAPI');
    }
}
