// ============================================================================
// SMS gateway abstraction.
// ----------------------------------------------------------------------------
// Development uses the "console" provider (OTP printed to server logs).
// Production: implement sendViaMsg91 / sendViaTwilio with real credentials.
// The rest of the codebase only ever calls sendSms() — swapping providers
// touches this file alone.
// ============================================================================
import { env } from '../config/env';

export async function sendSms(phone: string, message: string): Promise<void> {
  switch (env.smsProvider) {
    case 'console':
      // DEVELOPMENT ONLY — never enable in production, OTPs would hit logs.
      console.log(`[sms:console] to=${phone} :: ${message}`);
      return;
    case 'msg91':
      // TODO(integration): POST to MSG91 flow API with env.smsApiKey.
      throw new Error('[sms] msg91 provider not configured yet');
    case 'twilio':
      // TODO(integration): use Twilio SDK with env.smsApiKey.
      throw new Error('[sms] twilio provider not configured yet');
    default:
      throw new Error(`[sms] Unknown SMS_PROVIDER: ${env.smsProvider}`);
  }
}

export async function sendOtpSms(phone: string, otp: string): Promise<void> {
  await sendSms(phone, `${otp} is your OneTappe verification code. Valid for 5 minutes. Do not share it with anyone.`);
}
