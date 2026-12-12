const RESEND_ENDPOINT = 'https://api.resend.com/emails';

const EMAIL_DELIVERY_UNAVAILABLE_ERROR = Object.freeze({
  statusCode: 503,
  code: 'EMAIL_DELIVERY_UNAVAILABLE',
  message: 'Email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM.',
});

function emailDeliveryUnavailable() {
  const error = new Error(EMAIL_DELIVERY_UNAVAILABLE_ERROR.message);
  error.statusCode = EMAIL_DELIVERY_UNAVAILABLE_ERROR.statusCode;
  error.code = EMAIL_DELIVERY_UNAVAILABLE_ERROR.code;
  return error;
}

function isProduction() {
  return process.env.NODE_ENV === 'production';
}

async function sendVerificationEmail({ to, verificationUrl, fetchImpl = fetch }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    if (isProduction()) {
      throw emailDeliveryUnavailable();
    }
    console.log('\n=== LOCAL DEV: Email verification URL ===');
    console.log(`To: ${to}`);
    console.log(`Open in browser: ${verificationUrl}`);
    console.log('==========================================\n');
    return;
  }
  const response = await fetchImpl(RESEND_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [to],
      subject: 'Verify your FINBANK account',
      html: `<p>Welcome to FINBANK.</p><p><a href="${verificationUrl}">Verify your email address</a></p><p>This link expires in 24 hours. If you did not request this, you can ignore this email.</p>`,
    }),
  });
  if (!response.ok) {
    const error = new Error('Verification email could not be sent.');
    error.statusCode = 503;
    error.code = 'EMAIL_DELIVERY_UNAVAILABLE';
    throw error;
  }
}

module.exports = { sendVerificationEmail };
