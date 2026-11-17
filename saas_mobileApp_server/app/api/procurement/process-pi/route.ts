import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";

/**
 * Web app/api/procurement/process-pi reads a proforma invoice with Gemini
 * (backend/services/aiProcessor.ts, package @google/generative-ai). That package is not installed
 * on the mobile server and no new dependency may be added, so this route is NOT ported: it answers
 * 501 with a plain message the PO Generator shows, instead of an opaque 404.
 */
export async function POST(request: NextRequest) {
    const { user, response } = await getAuthenticatedUser(request);
    if (!user) return response!;
    return NextResponse.json(
        { error: "Reading a PI is only available on the web app for now. Open PO Generator on the web to process this file." },
        { status: 501 }
    );
}
