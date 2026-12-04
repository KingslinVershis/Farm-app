import nodemailer, { type Transporter } from 'nodemailer';
import type { OtpPurpose } from '@/lib/otpStore';

export interface SendOtpEmailResult {
  sent: boolean;
  messageId?: string;
  previewUrl?: string;
  isTestTransport?: boolean;
  error?: string;
  missingConfig?: boolean;
}

export interface SendOtpEmailParams {
  toEmail: string;
  username?: string | null;
  code: string;
  purpose: OtpPurpose;
  appOrigin?: string;
}

const PURPOSE_COPY: Record<
  OtpPurpose,
  {
    badge: string;
    heading: string;
    subheading: string;
    subjectPrefix: string;
    bodyText: (email: string) => string;
    ignoreText?: string;
  }
> = {
  'forgot-password': {
    badge: 'ACCOUNT RECOVERY',
    heading: 'Reset Your Password',
    subheading: 'One-Time Security Verification',
    subjectPrefix: 'Password Reset Code',
    bodyText: (email) =>
      `We received a request to reset the password for your account (<strong style="color:#34d399;">${email}</strong>). Enter this 6-digit verification code to continue:`,
  },
  signup: {
    badge: 'EMAIL VERIFICATION',
    heading: 'Welcome',
    subheading: 'Activate Your Farmer Account',
    subjectPrefix: 'Sign-Up Verification Code',
    bodyText: (email) =>
      `Thanks for registering <strong style="color:#34d399;">${email}</strong>. Enter the 6-digit code below to verify your email address and complete account creation:`,
    ignoreText:
      'If you did not try to create an account, no action is needed and you can safely ignore this email.',
  },
  'change-password': {
    badge: 'SECURITY CONFIRMATION',
    heading: 'Confirm Password Change',
    subheading: 'Account Settings Verification',
    subjectPrefix: 'Password Change Code',
    bodyText: (email) =>
      `A password update was requested for your account (<strong style="color:#34d399;">${email}</strong>). Enter this 6-digit verification code in the confirmation popup to apply your new password:`,
    ignoreText:
      'If you did not initiate this password change, please review your account security immediately.',
  },
};

/**
 * Sends a styled 6-digit OTP verification email via authenticated SMTP (nodemailer).
 * Supports 'forgot-password', 'signup', and 'change-password' flows.
 */
export async function sendVerificationOtpEmail({
  toEmail,
  username,
  code,
  purpose,
  appOrigin,
}: SendOtpEmailParams): Promise<SendOtpEmailResult> {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = (
    process.env.SMTP_USER ||
    process.env.EMAIL_USER ||
    process.env.GMAIL_USER ||
    ''
  ).trim();
  const rawPass =
    process.env.SMTP_PASS ||
    process.env.EMAIL_PASS ||
    process.env.GMAIL_PASS ||
    process.env.GMAIL_APP_PASSWORD ||
    '';
  const pass = host.includes('gmail.com') ? rawPass.replace(/\s+/g, '') : rawPass.trim();
  const from = (process.env.SMTP_FROM || (user ? `Precision Farm OS Support <${user}>` : '')).trim();

  const hasLiveCredentials = Boolean(user && pass);

  if (!hasLiveCredentials && process.env.NODE_ENV === 'production') {
    return {
      sent: false,
      missingConfig: true,
      error: 'SMTP email delivery requires SMTP_USER and SMTP_PASS in environment configuration.',
    };
  }

  try {
    let transporter: Transporter;
    let senderAddress = from;
    let isTestTransport = false;

    if (hasLiveCredentials) {
      transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        tls: { rejectUnauthorized: false },
      });
    } else {
      const testAccount = await nodemailer.createTestAccount();
      transporter = nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: { user: testAccount.user, pass: testAccount.pass },
      });
      senderAddress = `Precision Farm OS Support <${testAccount.user}>`;
      isTestTransport = true;
    }

    const copy = PURPOSE_COPY[purpose];
    const displayName = username?.trim() || 'Farmer';
    const resolvedOrigin =
      appOrigin ||
      process.env.NEXT_PUBLIC_APP_URL ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : undefined) ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined) ||
      'http://localhost:3000';
    const baseOrigin = resolvedOrigin.replace(/\/+$/, '');

    const html = `
      <!DOCTYPE html>
      <html>
        <body style="margin:0; padding:24px 12px; background-color:#f1f5f9; font-family:'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Arial, sans-serif;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:540px; margin:0 auto; background-color:#0b1220; border-radius:20px; overflow:hidden; border:1px solid #1e293b; box-shadow:0 20px 45px rgba(2,6,23,0.35);">
            <!-- Top Gradient Accent Strip -->
            <tr>
              <td style="height:5px; background:linear-gradient(90deg, #10b981, #14b8a6, #06b6d4); font-size:0; line-height:0;">&nbsp;</td>
            </tr>

            <!-- Header -->
            <tr>
              <td style="padding:26px 32px 20px; border-bottom:1px solid rgba(255,255,255,0.08); background:linear-gradient(135deg, rgba(16,185,129,0.16) 0%, rgba(6,182,212,0.08) 100%);">
                <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                  <tr>
                    <td>
                      <span style="display:inline-block; padding:4px 10px; border-radius:999px; background-color:rgba(16,185,129,0.16); border:1px solid rgba(52,211,153,0.35); color:#34d399; font-size:10px; font-weight:800; letter-spacing:1.4px; text-transform:uppercase;">
                        ${copy.badge}
                      </span>
                      <h1 style="margin:10px 0 4px; font-size:22px; font-weight:800; color:#ffffff; letter-spacing:-0.3px;">
                        ${copy.heading}
                      </h1>
                      <p style="margin:0; font-size:13px; color:#94a3b8; font-weight:500;">
                        ${copy.subheading}
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Body -->
            <tr>
              <td style="padding:28px 32px;">
                <p style="margin:0 0 12px; font-size:15px; color:#f8fafc;">
                  Hello <strong>${displayName}</strong>,
                </p>
                <p style="margin:0 0 22px; font-size:14px; line-height:1.65; color:#cbd5e1;">
                  ${copy.bodyText(toEmail)}
                </p>

                <!-- OTP Code Card -->
                <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color:#111c30; border:1px solid rgba(16,185,129,0.4); border-radius:16px; margin:0 0 20px;">
                  <tr>
                    <td style="padding:22px 20px; text-align:center;">
                      <div style="font-size:10px; font-weight:700; letter-spacing:1.8px; text-transform:uppercase; color:#94a3b8; margin-bottom:12px;">
                        6-Digit Verification Code
                      </div>
                      <div style="margin:0 auto 8px; display:inline-block; padding:12px 24px; background-color:#08101e; border:2px dashed rgba(52,211,153,0.5); border-radius:12px; user-select:all; -webkit-user-select:all; -moz-user-select:all; cursor:pointer;" title="Click or tap to select code">
                        <span style="display:inline-block; font-family:'Courier New', Courier, monospace; font-size:36px; font-weight:900; letter-spacing:12px; padding-left:12px; color:#34d399; user-select:all; -webkit-user-select:all; -moz-user-select:all;">${code}</span>
                      </div>
                      <div style="margin-top:8px;">
                        <span style="display:inline-block; padding:6px 14px; border-radius:8px; background-color:rgba(16,185,129,0.12); border:1px solid rgba(52,211,153,0.3); font-size:12px; font-weight:700; color:#6ee7b7; user-select:none;">
                          &#128070;&nbsp; Click or tap code above to select &amp; copy
                        </span>
                      </div>
                      ${
                        purpose === 'forgot-password'
                          ? `
                      <div style="margin-top:16px; border-top:1px solid rgba(255,255,255,0.08); padding-top:14px;">
                        <a
                          href="${baseOrigin}/forgot-password?email=${encodeURIComponent(toEmail)}&code=${encodeURIComponent(code)}"
                          target="_blank"
                          rel="noopener noreferrer"
                          style="display:inline-block; padding:9px 18px; border-radius:10px; background:linear-gradient(90deg, #10b981, #06b6d4); color:#ffffff; font-size:12px; font-weight:800; text-decoration:none; letter-spacing:0.2px;"
                        >
                          Auto-Fill &amp; Reset Password &rarr;
                        </a>
                      </div>
                      `
                          : purpose === 'signup'
                          ? `
                      <div style="margin-top:16px; border-top:1px solid rgba(255,255,255,0.08); padding-top:14px;">
                        <a
                          href="${baseOrigin}/signup?email=${encodeURIComponent(toEmail)}&code=${encodeURIComponent(code)}"
                          target="_blank"
                          rel="noopener noreferrer"
                          style="display:inline-block; padding:9px 18px; border-radius:10px; background:linear-gradient(90deg, #10b981, #06b6d4); color:#ffffff; font-size:12px; font-weight:800; text-decoration:none; letter-spacing:0.2px;"
                        >
                          Auto-Fill &amp; Activate Account &rarr;
                        </a>
                      </div>
                      `
                          : ''
                      }
                    </td>
                  </tr>
                </table>

                <!-- Expiry Warning Pill -->
                <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 18px;">
                  <tr>
                    <td style="padding:10px 14px; border-radius:10px; background-color:rgba(245,158,11,0.1); border:1px solid rgba(245,158,11,0.3); font-size:12px; color:#fcd34d; font-weight:600;">
                      &#9201;&nbsp; This verification code expires automatically in <strong>5 minutes</strong>.
                    </td>
                  </tr>
                </table>

                ${
                  copy.ignoreText
                    ? `<p style="margin:0; font-size:12px; line-height:1.6; color:#94a3b8;">
                  ${copy.ignoreText}
                </p>`
                    : ''
                }
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td style="padding:16px 32px; background-color:#070d18; border-top:1px solid rgba(255,255,255,0.06); text-align:center;">
                <p style="margin:0; font-size:11px; color:#64748b;">
                  &copy; ${new Date().getFullYear()} Precision Farm Management OS. All rights reserved.
                </p>
              </td>
            </tr>
          </table>
        </body>
      </html>
    `;

    const text = [
      `Hello ${displayName},`,
      '',
      `Your verification code is: ${code}`,
      ...(purpose === 'forgot-password'
        ? [`Direct reset link: ${baseOrigin}/forgot-password?email=${encodeURIComponent(toEmail)}&code=${encodeURIComponent(code)}`]
        : purpose === 'signup'
        ? [`Direct activation link: ${baseOrigin}/signup?email=${encodeURIComponent(toEmail)}&code=${encodeURIComponent(code)}`]
        : []),
      '',
      'This code is valid for 5 minutes.',
      ...(copy.ignoreText ? [copy.ignoreText] : []),
    ].join('\n');

    const info = await transporter.sendMail({
      from: senderAddress,
      to: toEmail,
      subject: `${copy.subjectPrefix}: ${code}`,
      text,
      html,
    });

    const previewUrl = isTestTransport ? nodemailer.getTestMessageUrl(info) || undefined : undefined;
    if (previewUrl) {
      console.info(`[Mailer] Ethereal test inbox preview for ${toEmail}: ${previewUrl}`);
    }

    return {
      sent: true,
      messageId: info.messageId,
      previewUrl,
      isTestTransport,
    };
  } catch (err: any) {
    console.error('[Mailer] Failed to send verification email:', err);
    const rawMsg = String(err?.message || '');
    const isAuthError = err?.code === 'EAUTH' || err?.responseCode === 535 || rawMsg.includes('535');
    return {
      sent: false,
      error: isAuthError
        ? 'SMTP authentication failed (535): Verify SMTP_USER and use a valid 16-character Google App Password (with 2-Step Verification enabled on that exact account) in .env.local.'
        : rawMsg || 'SMTP mail delivery failed.',
    };
  }
}

export async function sendPasswordResetEmail(
  toEmail: string,
  username: string | null | undefined,
  code: string,
  appOrigin?: string
): Promise<SendOtpEmailResult> {
  return sendVerificationOtpEmail({
    toEmail,
    username,
    code,
    purpose: 'forgot-password',
    appOrigin,
  });
}

export interface HerbicideAlertPayload {
  to: string;
  farmerName?: string;
  planTitle?: string;
  transplantingDate?: string;
  scheduledDate?: string;
  language?: 'ta' | 'en';
}

/**
 * Sends a stylized bilingual (Tamil & English) Herbicide Application Alert Email.
 */
export async function sendHerbicideAlertEmail({
  to,
  farmerName = 'Farmer',
  planTitle = 'Paddy Cultivation Plan',
  transplantingDate,
  scheduledDate,
  language = 'en',
}: HerbicideAlertPayload) {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = (
    process.env.SMTP_USER ||
    process.env.EMAIL_USER ||
    process.env.GMAIL_USER ||
    'kvking011@gmail.com'
  ).trim();
  const rawPass =
    process.env.SMTP_PASS ||
    process.env.EMAIL_PASS ||
    process.env.GMAIL_PASS ||
    process.env.GMAIL_APP_PASSWORD ||
    'agoinqwgzmczerwy';
  const pass = host.includes('gmail.com') ? rawPass.replace(/\s+/g, '') : rawPass.trim();
  const from = (process.env.SMTP_FROM || (user ? `Precision Farm OS Support <${user}>` : '')).trim();

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    tls: { rejectUnauthorized: false },
  });

  const isTa = language === 'ta';

  const subject = isTa
    ? `🌾 பண்ணை வழிகாட்டி: களைக்கொல்லி தெளிக்கும் நினைவூட்டல் (நட்ட 3வது நாள்)`
    : `🌾 Field Alert: Herbicide Application Reminder (Day 3 After Transplanting)`;

  const html = `
    <!DOCTYPE html>
    <html lang="${isTa ? 'ta' : 'en'}">
      <head>
        <meta charset="utf-8" />
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; color: #1e293b; margin: 0; padding: 20px; }
          .card { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.06); }
          .header { background: linear-gradient(135deg, #059669, #0d9488); padding: 32px 24px; text-align: center; color: #ffffff; }
          .header h1 { margin: 0 0 6px 0; font-size: 24px; font-weight: 800; }
          .header p { margin: 0; font-size: 13px; opacity: 0.9; }
          .content { padding: 28px 24px; line-height: 1.6; }
          .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #ecfdf5; color: #047857; font-size: 12px; font-weight: 700; border: 1px solid #a7f3d0; margin-bottom: 16px; }
          .info-box { background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 16px; margin: 20px 0; }
          .info-row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px dashed #dcfce7; font-size: 13px; }
          .info-row:last-child { border-bottom: none; }
          .info-label { color: #15803d; font-weight: 600; }
          .info-val { color: #1e293b; font-weight: 700; text-align: right; }
          .instructions { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin: 20px 0; }
          .instructions h3 { margin: 0 0 10px 0; font-size: 15px; color: #0f172a; }
          .instructions ul { margin: 0; padding-left: 20px; font-size: 13px; color: #334155; }
          .instructions li { margin-bottom: 8px; }
          .footer { background: #f1f5f9; padding: 16px 24px; text-align: center; font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="header">
            <h1>🌾 Precision Farm OS</h1>
            <p>${isTa ? 'தானியங்கி விவசாய ஆலோசனை மற்றும் நினைவூட்டல்' : 'Automated Agricultural Advisory & Field Alerts'}</p>
          </div>
          <div class="content">
            <span class="badge">${isTa ? 'பருவம் 3: களை நிர்வாகம்' : 'Phase 3: Weed Management Alert'}</span>
            <h2 style="font-size: 18px; color: #0f172a; margin-top: 0;">
              ${isTa ? `வணக்கம் ${farmerName},` : `Dear ${farmerName},`}
            </h2>
            <p style="font-size: 14px; color: #475569;">
              ${
                isTa
                  ? `உங்கள் பயிர் திட்டத்தில் (<strong>${planTitle}</strong>) நடும் பருவம் (Phase 2) முடிவடைந்ததையடுத்து, நட்ட 3வது நாளில் களைக்கொல்லி மருந்து தெளிக்க வேண்டிய நேரம் இதுவாகும்.`
                  : `Following the completion of your Transplanting Phase (Phase 2) for <strong>${planTitle}</strong>, it is now time to apply your scheduled pre-emergence herbicide (Scheduled Day 3 After Transplanting).`
              }
            </p>

            <div class="info-box">
              <div class="info-row">
                <span class="info-label">${isTa ? 'பணி' : 'Action Item'}:</span>
                <span class="info-val">${isTa ? 'களைக்கொல்லி தெளித்தல் (Pre-emergence Herbicide)' : 'Pre-emergence Herbicide Application'}</span>
              </div>
              ${
                transplantingDate
                  ? `
                <div class="info-row">
                  <span class="info-label">${isTa ? 'நடவு செய்த நாள்' : 'Transplanting Date'}:</span>
                  <span class="info-val">${transplantingDate}</span>
                </div>
              `
                  : ''
              }
              ${
                scheduledDate
                  ? `
                <div class="info-row">
                  <span class="info-label">${isTa ? 'பரிந்துரைக்கப்பட்ட நாள்' : 'Scheduled Alert Date'}:</span>
                  <span class="info-val" style="color: #059669;">${scheduledDate} (Day 3)</span>
                </div>
              `
                  : ''
              }
            </div>

            <div class="instructions">
              <h3>${isTa ? '📋 விவசாய வழிகாட்டுதல்கள் (TNAU பரிந்துரை):' : '📋 Agronomic Guidelines (TNAU Standards):'}</h3>
              <ul>
                ${
                  isTa
                    ? `
                  <li><strong>மருந்து பரிந்துரை:</strong> பிரிட்டிலாக்ளோர் 50% EC (Pretilachlor 500 மிலி/ஏக்கர்) அல்லது பியூட்டாகுளோர் 50% EC (Butachlor 1000 மிலி/ஏக்கர்).</li>
                  <li><strong>நீர் மேலாண்மை:</strong> மருந்து தெளிக்கும் போது வயலில் 2-3 செ.மீ (1 அங்குலம்) மெல்லிய நீர் அளவு சமமாக இருக்க வேண்டும். அடுத்த 48 மணி நேரத்திற்கு நீரை வடிக்கக் கூடாது.</li>
                  <li><strong>கால அளவு:</strong> நடவு நட்ட 3 முதல் 5 நாட்களுக்குள் கட்டாயம் தெளிக்க வேண்டும். தாமதித்தால் முளைத்த களைகளை கட்டுப்படுத்துவது கடினம்.</li>
                `
                    : `
                  <li><strong>Recommended Chemical:</strong> Pretilachlor 50% EC (@ 500 ml/acre) or Butachlor 50% EC (@ 1000 ml/acre) mixed with sand or sprayed.</li>
                  <li><strong>Water Level:</strong> Maintain a thin, uniform water layer of 2-3 cm (1 inch) across the field. Do not drain field water for the next 48 hours so the herbicide barrier remains intact.</li>
                  <li><strong>Time Window:</strong> Must be applied strictly between 3 to 5 days after transplanting for 100% pre-emergence weed suppression.</li>
                `
                }
              </ul>
            </div>

            <p style="font-size: 12px; color: #64748b; margin-top: 24px;">
              ${
                isTa
                  ? 'இந்த தானியங்கி அறிவிப்பு உங்கள் பயிர் மேலாண்மை அமைப்பால் அனுப்பப்பட்டது.'
                  : 'This automated notification was generated by your Precision Farm Management OS.'
              }
            </p>
          </div>
          <div class="footer">
            &copy; ${new Date().getFullYear()} Precision Farm Management OS. All rights reserved.
          </div>
        </div>
      </body>
    </html>
  `;

  return await transporter.sendMail({
    from,
    to,
    subject,
    html,
  });
}
