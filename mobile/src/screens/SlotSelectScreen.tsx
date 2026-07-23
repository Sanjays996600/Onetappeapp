// ============================================================================
// SCREEN 7: Date & time slot — pick a day (next 7 days) and an hourly slot.
// Creates the booking (server re-validates everything) then goes to Payment.
// ============================================================================
import React, { useEffect, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, ApiClientError } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { ErrorText, PrimaryButton, Screen, Subtitle, Title } from '../components/ui';
import { colors, radius, spacing } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'SlotSelect'>;

interface Slot {
  start: string;
  label: string;
  available: boolean;
}
interface Address {
  id: string;
  isDefault: boolean;
}
interface CreatedBooking {
  booking: { id: string; amountInr: number };
}

function nextDays(n: number): string[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.now() + i * 86400000);
    return d.toISOString().slice(0, 10);
  });
}

export default function SlotSelectScreen({ navigation, route }: Props) {
  const { packageId, packageName, priceInr } = route.params;
  const days = nextDays(7);
  const [date, setDate] = useState(days[0]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelected(null);
    api.get<{ slots: Slot[] }>(`/bookings/slots?date=${date}`).then((d) => setSlots(d.slots)).catch(() => {});
  }, [date]);

  async function book() {
    if (!selected) return;
    setError(null);
    setLoading(true);
    try {
      // Book against the default saved address.
      const addresses = await api.get<Address[]>('/addresses');
      const addr = addresses.find((a) => a.isDefault) ?? addresses[0];
      if (!addr) throw new Error('No saved address');

      const created = await api.post<CreatedBooking>('/bookings', {
        addressId: addr.id,
        packageId,
        slotStart: selected,
      });
      navigation.navigate('Payment', { bookingId: created.booking.id, amountInr: created.booking.amountInr });
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Could not create the booking.');
    } finally {
      setLoading(false);
    }
  }

  const chip = (active: boolean, disabled = false) => ({
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: active ? colors.primary : colors.border,
    backgroundColor: active ? colors.primary : colors.card,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
    opacity: disabled ? 0.4 : 1,
  });

  return (
    <Screen>
      <Title>Pick date & time</Title>
      <Subtitle>{packageName} · ₹{priceInr}</Subtitle>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 52 }}>
        {days.map((d) => (
          <TouchableOpacity key={d} style={chip(d === date)} onPress={() => setDate(d)}>
            <Text style={{ color: d === date ? '#fff' : colors.text, fontWeight: '600' }}>
              {new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.md, flex: 1 }}>
        {slots.map((s) => (
          <TouchableOpacity
            key={s.start}
            style={chip(s.start === selected, !s.available)}
            disabled={!s.available}
            onPress={() => setSelected(s.start)}
          >
            <Text style={{ color: s.start === selected ? '#fff' : colors.text }}>{s.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ErrorText message={error} />
      <PrimaryButton label={`Proceed to pay ₹${priceInr}`} onPress={book} disabled={!selected} loading={loading} />
    </Screen>
  );
}
