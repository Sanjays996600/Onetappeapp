// ============================================================================
// SCREEN 3: Sign-Up — full name, date of birth, email.
// Appears only for new users (server said profileComplete=false).
// On success the app moves automatically to the address-selection screen.
// ============================================================================
import React, { useState } from 'react';
import { ScrollView } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, ApiClientError } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { ErrorText, Field, PrimaryButton, Screen, Subtitle, Title } from '../components/ui';

type Props = NativeStackScreenProps<RootStackParamList, 'Signup'>;

export default function SignupScreen({ navigation }: Props) {
  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState(''); // YYYY-MM-DD
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dobValid = /^\d{4}-\d{2}-\d{2}$/.test(dob) && !Number.isNaN(Date.parse(dob));
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const canSubmit = fullName.trim().length >= 2 && dobValid && emailValid;

  async function submit() {
    setError(null);
    setLoading(true);
    try {
      await api.post('/users/me/profile', { fullName: fullName.trim(), dob, email: email.trim() });
      // Automatic hand-off to the address step (server nextStep=ADD_ADDRESS).
      navigation.reset({ index: 0, routes: [{ name: 'AddressSetup' }] });
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Could not save your details.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Title>Tell us about you</Title>
        <Subtitle>Just a few details to set up your account.</Subtitle>
        <Field label="Full name" value={fullName} onChangeText={setFullName} placeholder="Priya Sharma" />
        <Field
          label="Date of birth (YYYY-MM-DD)"
          value={dob}
          onChangeText={setDob}
          placeholder="1996-04-12"
          keyboardType="numbers-and-punctuation"
          maxLength={10}
        />
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          placeholder="priya@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
        />
        <ErrorText message={error} />
        <PrimaryButton label="Continue" onPress={submit} disabled={!canSubmit} loading={loading} />
      </ScrollView>
    </Screen>
  );
}
