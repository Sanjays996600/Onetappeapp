// ============================================================================
// SCREEN 6: Package selection — e.g. House Help: 2 hrs ₹199 / 4 hrs ₹399.
// Prices come from the server catalogue; the app never computes prices.
// ============================================================================
import React, { useEffect, useState } from 'react';
import { FlatList, Text, TouchableOpacity } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { Card, ErrorText, Screen, Subtitle, Title } from '../components/ui';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'PackageSelect'>;

interface Pkg {
  id: string;
  name: string;
  durationMinutes: number;
  priceInr: number;
}

export default function PackageSelectScreen({ navigation, route }: Props) {
  const { serviceId, serviceName } = route.params;
  const [packages, setPackages] = useState<Pkg[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ packages: Pkg[] }>(`/services/${serviceId}/packages`)
      .then((d) => setPackages(d.packages))
      .catch(() => setError('Could not load packages.'));
  }, [serviceId]);

  return (
    <Screen>
      <Title>{serviceName}</Title>
      <Subtitle>Choose how long you need help for.</Subtitle>
      <ErrorText message={error} />
      <FlatList
        data={packages}
        keyExtractor={(p) => p.id}
        renderItem={({ item }) => (
          <TouchableOpacity
            onPress={() =>
              navigation.navigate('SlotSelect', {
                packageId: item.id,
                packageName: `${serviceName} · ${item.name}`,
                priceInr: item.priceInr,
              })
            }
            activeOpacity={0.7}
          >
            <Card style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text }}>{item.name}</Text>
              <Text style={{ fontSize: 18, fontWeight: '700', color: colors.primary }}>₹{item.priceInr}</Text>
            </Card>
          </TouchableOpacity>
        )}
      />
    </Screen>
  );
}
