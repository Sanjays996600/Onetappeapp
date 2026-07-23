// ============================================================================
// SCREEN 11: Profile — own details, service PIN card, booking history, logout.
// Only ever shows the LOGGED-IN user's data (server enforces it; there is no
// API to fetch anyone else).
// ============================================================================
import React, { useEffect, useState } from 'react';
import { FlatList, Text } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, clearToken } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { Card, PrimaryButton, Screen, Subtitle, Title } from '../components/ui';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Profile'>;

interface Me {
  fullName: string | null;
  phone: string;
  email: string | null;
}
interface BookingRow {
  id: string;
  status: string;
  amountInr: number;
  createdAt: string;
  service: { name: string };
  package: { name: string };
}

export default function ProfileScreen({ navigation }: Props) {
  const [me, setMe] = useState<Me | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [bookings, setBookings] = useState<BookingRow[]>([]);

  useEffect(() => {
    api.get<Me>('/users/me').then(setMe).catch(() => {});
    api.get<{ servicePin: string }>('/users/me/service-pin').then((d) => setPin(d.servicePin)).catch(() => {});
    api.get<BookingRow[]>('/bookings').then(setBookings).catch(() => {});
  }, []);

  async function logout() {
    await clearToken();
    navigation.reset({ index: 0, routes: [{ name: 'PhoneLogin' }] });
  }

  return (
    <Screen>
      <Title>{me?.fullName ?? 'My profile'}</Title>
      <Subtitle>
        {me?.phone} {me?.email ? `· ${me.email}` : ''}
      </Subtitle>

      <Card>
        <Text style={{ color: colors.textMuted }}>Your job-start PIN (share only at your door)</Text>
        <Text style={{ fontSize: 28, fontWeight: '800', letterSpacing: 6, color: colors.primary, marginTop: 4 }}>
          {pin ?? '····'}
        </Text>
      </Card>

      <Text style={{ fontWeight: '700', fontSize: 16, color: colors.text, marginBottom: 8 }}>Past bookings</Text>
      <FlatList
        data={bookings}
        keyExtractor={(b) => b.id}
        renderItem={({ item }) => (
          <Card>
            <Text style={{ fontWeight: '600', color: colors.text }}>
              {item.service.name} · {item.package.name}
            </Text>
            <Text style={{ color: colors.textMuted, marginTop: 2 }}>
              ₹{item.amountInr} · {item.status} · {new Date(item.createdAt).toLocaleDateString('en-IN')}
            </Text>
          </Card>
        )}
        ListEmptyComponent={<Text style={{ color: colors.textMuted }}>No bookings yet.</Text>}
      />

      <PrimaryButton label="Log out" onPress={logout} />
    </Screen>
  );
}
