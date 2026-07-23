// ============================================================================
// SCREEN 1: Phone login — user enters their mobile number, we send an OTP.
// Validation mirrors the backend rule: Indian mobile, 10 digits, starts 6-9.
// ============================================================================
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, ApiClientError } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { ErrorText, Field, PrimaryButton, Screen, Subtitle, Title } from '../components/ui';

type Props = NativeStackScreenProps<RootStackParamList, 'PhoneLogin'>;

export default function PhoneLoginScreen({ navigation }: Props) {
  const [digits, setDigits] = useState(''); // the 10 digits after +91
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = /^[6-9]\d{9}$/.test(digits);

  async function sendOtp() {
    setError(null);
    setLoading(true);
    try {
      const phone = `+91${digits}`;
      await api.post('/auth/otp/request', { phone });
      navigation.navigate('OtpVerify', { phone });
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Could not send OTP. Check your connection.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Title>Welcome to OneTappe</Title>
        <Subtitle>Enter your mobile number. We'll send you a one-time password.</Subtitle>
        <Field
          label="Mobile number (+91)"
          keyboardType="number-pad"
          maxLength={10}
          value={digits}
          onChangeText={(t) => setDigits(t.replace(/\D/g, ''))}
          placeholder="9876543210"
          autoFocus
        />
        <ErrorText message={error} />
        <PrimaryButton label="Send OTP" onPress={sendOtp} disabled={!valid} loading={loading} />
      </KeyboardAvoidingView>
    </Screen>
  );
}
