
interface PasswordResetEmail {
  subject: string;
  html: string;
}

const escapeHtml = (value: string): string => {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]!);
};

const forgetPasswordEmail = (
  name: string,
  resetUrl: string
): PasswordResetEmail => {
  const safeName = escapeHtml(name || "there");
  const safeUrl = escapeHtml(resetUrl);

  return {
    subject: "Reset Your CommerceOS Password",

    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Reset Your Password - CommerceOS</title>
      </head>

      <body style="margin:0;padding:0;background:#f4f6fa;font-family:Arial,Helvetica,sans-serif;color:#1e293b;">

        <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 15px;background:#f4f6fa;">
          <tr>
            <td align="center">

              <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e8edf4;">

                <!-- Header -->
                <tr>
                  <td style="padding:30px 35px;border-bottom:1px solid #edf0f5;">
                    <h2 style="margin:0;font-size:24px;font-weight:800;color:#2563eb;">
                      CommerceOS<span style="color:#111827;">.</span>
                    </h2>
                  </td>
                </tr>

                <!-- Content -->
                <tr>
                  <td style="padding:40px 35px 25px;">

                    <p style="margin:0 0 12px;font-size:15px;color:#64748b;">
                      Hello ${safeName},
                    </p>

                    <h1 style="margin:0 0 18px;font-size:27px;line-height:1.3;color:#111827;">
                      Forgot your password?
                    </h1>

                    <p style="margin:0 0 28px;font-size:15px;line-height:1.8;color:#64748b;">
                      No worries! We received a request to reset the password associated with your CommerceOS account.
                      Click the button below to create a new password.
                    </p>

                    <!-- Button -->
                    <table cellpadding="0" cellspacing="0">
                      <tr>
                        <td style="background:#2563eb;border-radius:7px;">
                          <a href="${safeUrl}" target="_blank"
                            style="display:inline-block;padding:15px 28px;color:#ffffff;text-decoration:none;font-size:15px;font-weight:600;">
                            Reset My Password →
                          </a>
                        </td>
                      </tr>
                    </table>

                    <!-- Expiration -->
                    <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:30px;background:#eff6ff;border-radius:8px;">
                      <tr>
                        <td style="padding:16px 18px;">
                          <p style="margin:0;font-size:13px;line-height:1.7;color:#1d4ed8;">
                            <strong>Security Notice</strong><br/>
                            This password reset link will expire in <strong>5 minutes</strong> for your security.
                          </p>
                        </td>
                      </tr>
                    </table>

                    <p style="margin:30px 0 10px;font-size:13px;line-height:1.7;color:#64748b;">
                      If the button doesn't work, copy and paste this link into your browser:
                    </p>

                    <p style="margin:0;font-size:12px;line-height:1.7;word-break:break-all;">
                      <a href="${safeUrl}" style="color:#2563eb;">${safeUrl}</a>
                    </p>

                    <p style="margin:30px 0 0;font-size:13px;line-height:1.7;color:#64748b;">
                      If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.
                    </p>

                    <p style="margin:25px 0 0;font-size:14px;line-height:1.7;color:#334155;">
                      Best regards,<br/>
                      <strong>CommerceOS Security Team</strong>
                    </p>

                  </td>
                </tr>

                <!-- Footer -->
                <tr>
                  <td style="padding:22px 35px;background:#f8fafc;border-top:1px solid #edf0f5;text-align:center;">
                    <p style="margin:0;font-size:12px;color:#94a3b8;line-height:1.7;">
                      © ${new Date().getFullYear()} CommerceOS. All rights reserved.<br/>
                      This is an automated security email. Please do not reply.
                    </p>
                  </td>
                </tr>

              </table>

            </td>
          </tr>
        </table>

      </body>
      </html>
    `,
  };
};

export default forgetPasswordEmail;
