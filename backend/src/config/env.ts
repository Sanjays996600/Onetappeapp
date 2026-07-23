// ============================================================================
// Environment configuration — single source of truth for all env vars.
// Fails fast at boot if a required secret is missing, so misconfiguration
// never reaches request handling.
// ============================================================================

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`[config] Missing required environment variable: ${name}`);
  return v;
}

export const env = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProd: process.env.NODE_ENV === 'production',

  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',

  // 32-byte hex key for AES-256-GCM encryption of the customer Service PIN
  servicePinKey: required('SERVICE_PIN_KEY'),

  smsProvider: process.env.SMS_PROVIDER ?? 'console',
  smsApiKey: process.env.SMS_API_KEY ?? '',

  payment: {
    keyId: process.env.PAYMENT_KEY_ID ?? '',
    keySecret: process.env.PAYMENT_KEY_SECRET ?? '',
    webhookSecret: process.env.PAYMENT_WEBHOOK_SECRET ?? '',
  },

  // Business rules (documented in .env.example)
  workerSearchRadiusKm: Number(process.env.WORKER_SEARCH_RADIUS_KM ?? 5),
  workerReachDeadlineMin: Number(process.env.WORKER_REACH_DEADLINE_MIN ?? 30),
  offerExpirySeconds: Number(process.env.OFFER_EXPIRY_SECONDS ?? 60),
};
