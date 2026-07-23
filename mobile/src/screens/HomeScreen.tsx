// ============================================================================
// SCREEN 5: Home — the service catalogue.
// Live services (House Help) are tappable; coming-soon ones (Appliance
// Engineer in 30 min, Elder Care, Child Care…) render greyed out.
// Also surfaces the user's active booking so they can jump back to tracking.
// ============================================================================
import React, { useCallback, useState } from 'react';
import { FlatList, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { Card, Screen, Subtitle, Title } from '../components/ui';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Home'>;

interface Service {
  id: string;
  code: string;
  name: string;
  description: string;
  comingSoon: boolean;
}
interface BookingSummary {
  id: string;
  status: string;
  service: { name: string };
}

const ACTIVE_STATES = ['PAID', 'ASSIGNING', 'ASSIGNED', 'WORKER_EN_ROUTE', 'IN_PROGRESS'];

export default function HomeScreen({ navigation }: Props) {
  const [services, setServices] = useState<Service[]>([]);
  const [active, setActive] = useState<BookingSummary | null>(null);

  // Refresh on every focus so returning from a flow shows current state.
  useFocusEffect(
    useCallback(() => {
      api.get<Service[]>('/services').then(setServices).catch(() => {});
      api
        .get<BookingSummary[]>('/bookings')
        .then((list) => setActive(list.find((b) => ACTIVE_STATES.includes(b.status)) ?? null))
        .catch(() => {});
    }, []),
  );

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Title>OneTappe</Title>
        <Text style={{ color: colors.primary, fontWeight: '600' }} onPress={() => navigation.navigate('Profile')}>
          Profile
        </Text>
      </View>
      <Subtitle>What do you need help with today?</Subtitle>

      {active && (
        <TouchableOpacity onPress={() => navigation.navigate('Tracking', { bookingId: active.id })}>
          <Card style={{ borderColor: colors.primary, backgroundColor: '#EAF2FA' }}>
            <Text style={{ fontWeight: '700', color: colors.primary }}>
              Active booking: {active.service.name}
            </Text>
            <Text style={{ color: colors.textMuted, marginTop: 2 }}>Tap to view live status →</Text>
          </Card>
        </TouchableOpacity>
      )}

      <FlatList
        data={services}
        keyExtractor={(s) => s.id}
        renderItem={({ item }) => (
          <TouchableOpacity
            disabled={item.comingSoon}
            onPress={() => navigation.navigate('PackageSelect', { serviceId: item.id, serviceName: item.name })}
            activeOpacity={0.7}
          >
            <Card style={item.comingSoon ? { opacity: 0.5 } : undefined}>
              <Text style={{ fontSize: 17, fontWeight: '700', color: colors.text }}>{item.name}</Text>
              <Text style={{ color: colors.textMuted, marginTop: 4 }}>{item.description}</Text>
              {item.comingSoon && (
                <Text style={{ color: colors.accent, marginTop: 6, fontWeight: '600' }}>Coming soon</Text>
              )}
            </Card>
          </TouchableOpacity>
        )}
      />
    </Screen>
  );
}
