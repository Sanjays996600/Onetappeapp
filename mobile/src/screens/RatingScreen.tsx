// ============================================================================
// SCREEN 10: Rating — one submission rates the gig worker AND the OneTappe
// service, exactly as the product flow specifies.
// ============================================================================
import React, { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, ApiClientError } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { Card, ErrorText, Field, PrimaryButton, Screen, Title } from '../components/ui';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Rating'>;

function Stars({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', marginTop: 8 }}>
      {[1, 2, 3, 4, 5].map((s) => (
        <TouchableOpacity key={s} onPress={() => onChange(s)}>
          <Text style={{ fontSize: 34, marginRight: 6, color: s <= value ? colors.accent : colors.border }}>★</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export default function RatingScreen({ navigation, route }: Props) {
  const { bookingId } = route.params;
  const [workerStars, setWorkerStars] = useState(0);
  const [workerReview, setWorkerReview] = useState('');
  const [platformStars, setPlatformStars] = useState(0);
  const [platformReview, setPlatformReview] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setLoading(true);
    try {
      await api.post(`/bookings/${bookingId}/rating`, {
        workerStars,
        workerReview: workerReview.trim() || undefined,
        platformStars,
        platformReview: platformReview.trim() || undefined,
      });
      navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Could not submit your rating.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <Title>Rate your experience</Title>

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text }}>Your helper</Text>
        <Stars value={workerStars} onChange={setWorkerStars} />
        <Field label="" value={workerReview} onChangeText={setWorkerReview} placeholder="Anything to add? (optional)" />
      </Card>

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text }}>OneTappe service</Text>
        <Stars value={platformStars} onChange={setPlatformStars} />
        <Field label="" value={platformReview} onChangeText={setPlatformReview} placeholder="App feedback (optional)" />
      </Card>

      <ErrorText message={error} />
      <PrimaryButton
        label="Submit"
        onPress={submit}
        disabled={workerStars === 0 || platformStars === 0}
        loading={loading}
      />
    </Screen>
  );
}
