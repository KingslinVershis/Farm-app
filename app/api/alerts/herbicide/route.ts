import { NextRequest, NextResponse } from 'next/server';
import { getServerAuthenticatedUser } from '@/lib/serverAuth';
import { sendHerbicideAlertEmail } from '@/lib/mailer';

/**
 * POST /api/alerts/herbicide
 * Sends or schedules a Herbicide Application alert email (scheduled 3 days after transplanting).
 */
export async function POST(request: NextRequest) {
  try {
    const authUser = await getServerAuthenticatedUser(request);
    const body = await request.json().catch(() => ({}));

    // Resolve target email: body.email, or auth user's email, or fallback
    const targetEmail = (body.email || authUser?.email || '').trim();

    if (!targetEmail || !targetEmail.includes('@')) {
      return NextResponse.json(
        {
          success: false,
          error: 'A valid email address is required to receive the herbicide application alert.',
        },
        { status: 400 }
      );
    }

    const farmerName = body.farmerName || authUser?.username || 'Farmer';
    const planTitle = body.planTitle || 'Paddy Cultivation Plan';
    const language = (body.language || authUser?.language || 'en') as 'ta' | 'en';

    // Calculate dates
    const transplantDateObj = body.transplantingDate ? new Date(body.transplantingDate) : new Date();
    const scheduledDateObj = new Date(transplantDateObj.getTime() + 3 * 24 * 60 * 60 * 1000);

    const transplantingDateStr = transplantDateObj.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    const scheduledDateStr = scheduledDateObj.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    const info = await sendHerbicideAlertEmail({
      to: targetEmail,
      farmerName,
      planTitle,
      transplantingDate: transplantingDateStr,
      scheduledDate: scheduledDateStr,
      language,
    });

    return NextResponse.json({
      success: true,
      message: `Herbicide alert sent successfully to ${targetEmail}`,
      messageId: info.messageId,
      scheduledFor: scheduledDateStr,
      recipient: targetEmail,
    });
  } catch (error: any) {
    console.error('[HerbicideAlertAPI] Error sending alert email:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to dispatch herbicide alert email.',
      },
      { status: 500 }
    );
  }
}
