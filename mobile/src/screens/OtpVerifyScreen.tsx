// ============================================================================
// SCREEN 2: OTP verification — 6-digit code, 5-minute validity, resend timer.
// On success the SERVER decides the next screen:
//   * isNewUser / profile incomplete -> Signup
//   * returning user                  -> Home
// ============================================================================
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, ApiClientError, saveToken } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { ErrorText, Field, PrimaryButton, Screen, Subtitle, Title } from '../components/ui';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'OtpVerify'>;

interface VerifyResponse {
  token: string;
  isNewUser: boolean;
  profileComplete: boolean;
}

const RESEND_COOLDOWN_S = 30;

export default function OtpVerifyScreen({ navigation, route }: Props) {
  const { phone } = route.params;
  const [otp, setOtp] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_S);

  // Resend countdown ticker.
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function verify() {
    setError(null);
    setLoading(true);
    try {
      const data = await api.post<VerifyResponse>('/auth/otp/verify', { phone, otp });
      await saveToken(data.token);
      if (data.profileComplete) {
        navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
      } else {
        // New user (or unfinished onboarding) -> Sign-Up page.
        navigation.reset({ index: 0, routes: [{ name: 'Signup' }] });
      }
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Verification failed. Try again.');
    } finally {
      setLoading(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      await api.post('/auth/otp/request', { phone });
      setCooldown(RESEND_COOLDOWN_S);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Could not resend OTP.');
    }
  }

  return (
    <Screen>
      <Title>Verify your number</Title>
      <Subtitle>Enter the 6-digit code sent to {phone}</Subtitle>
      <Field
        label="OTP"
        keyboardType="number-pad"
        maxLength={6}
        value={otp}
        onChangeText={(t) => setOtp(t.replace(/\D/g, ''))}
        placeholder="••••••"
        autoFocus
      />
      <ErrorText message={error} />
      <PrimaryButton label="Verify & Continue" onPress={verify} disabled={otp.length !== 6} loading={loading} />
      <Text
        style={{ marginTop: 20, textAlign: 'center', color: cooldown > 0 ? colors.textMuted : colors.primary }}
        onPress={cooldown > 0 ? undefined : resend}
      >
        {cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}
      </Text>
    </Screen>
  );
}
