const RESEND_ENDPOINT = 'https://api.resend.com/emails';

async function sendVerificationEmail({ to, verificationUrl, fetchImpl = fetch }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    const error = new Error('Email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM.');
    error.statusCode = 503;
    error.code = 'EMAIL_DELIVERY_UNAVAILABLE';
    throw error;
  }
  const response = await fetchImpl(RESEND_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [to],
      subject: 'Verify your Ricoz account',
      html: `<p>Welcome to Ricoz.</p><p><a href="${verificationUrl}">Verify your email address</a></p><p>This link expires in 24 hours. If you did not request this, you can ignore this email.</p>`,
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
