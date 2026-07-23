// ============================================================================
// SCREEN 9: Tracking — the "your house help is on the way" screen.
// ----------------------------------------------------------------------------
// Polls /bookings/:id/tracking every 10s and renders by status:
//   ASSIGNING       "Finding a helper near you…"
//   WORKER_EN_ROUTE worker name, rating, distance, ETA + the 30-min deadline,
//                   plus the customer's permanent Service PIN to share at the
//                   door (fetched from /users/me/service-pin — owner only).
//   IN_PROGRESS     live countdown until jobEndsAt.
//   COMPLETED       -> Rating screen.
// ============================================================================
import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { Card, PrimaryButton, Screen, Subtitle, Title } from '../components/ui';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Tracking'>;

interface TrackingData {
  status: string;
  tracking: {
    workerName: string | null;
    workerRating: number;
    distanceKm: number | null;
    etaMinutes: number | null;
    reachDeadline: string | null;
    jobStartedAt: string | null;
    jobEndsAt: string | null;
  } | null;
}

const POLL_MS = 10_000;

export default function TrackingScreen({ navigation, route }: Props) {
  const { bookingId } = route.params;
  const [data, setData] = useState<TrackingData | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  // Poll booking status + worker position.
  useEffect(() => {
    let alive = true;
    const load = () =>
      api.get<TrackingData>(`/bookings/${bookingId}/tracking`).then((d) => alive && setData(d)).catch(() => {});
    load();
    const t = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [bookingId]);

  // One-second ticker for the in-progress countdown.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Fetch MY service PIN once a worker is on the way (shared at the door).
  useEffect(() => {
    if (data?.status === 'WORKER_EN_ROUTE' && !pin) {
      api.get<{ servicePin: string }>('/users/me/service-pin').then((d) => setPin(d.servicePin)).catch(() => {});
    }
  }, [data?.status, pin]);

  if (!data) {
    return (
      <Screen>
        <Title>Loading…</Title>
      </Screen>
    );
  }

  const t = data.tracking;
  const remainingMs = t?.jobEndsAt ? new Date(t.jobEndsAt).getTime() - now : 0;
  const mm = Math.max(0, Math.floor(remainingMs / 60000));
  const ss = Math.max(0, Math.floor((remainingMs % 60000) / 1000));

  return (
    <Screen>
      {(data.status === 'PAID' || data.status === 'ASSIGNING') && (
        <>
          <Title>Finding your helper…</Title>
          <Subtitle>We're matching you with a verified helper within 5 km of your address.</Subtitle>
        </>
      )}

      {(data.status === 'ASSIGNED' || data.status === 'WORKER_EN_ROUTE') && t && (
        <>
          <Title>{t.workerName ?? 'Your helper'} is on the way</Title>
          <Subtitle>
            ⭐ {t.workerRating.toFixed(1)} · {t.distanceKm != null ? `${t.distanceKm} km away` : 'locating…'} ·
            ETA {t.etaMinutes != null ? `${t.etaMinutes} min` : '—'}
          </Subtitle>
          <Card>
            <Text style={{ color: colors.textMuted }}>Share this PIN when your helper arrives:</Text>
            <Text style={{ fontSize: 36, fontWeight: '800', letterSpacing: 8, color: colors.primary, marginTop: 6 }}>
              {pin ?? '····'}
            </Text>
            <Text style={{ color: colors.textMuted, marginTop: 6, fontSize: 12 }}>
              Never share this PIN before the helper is at your door.
            </Text>
          </Card>
        </>
      )}

      {data.status === 'IN_PROGRESS' && t && (
        <>
          <Title>Job in progress</Title>
          <Card>
            <Text style={{ color: colors.textMuted }}>Time remaining</Text>
            <Text style={{ fontSize: 40, fontWeight: '800', color: colors.text }}>
              {String(mm).padStart(2, '0')}:{String(ss).padStart(2, '0')}
            </Text>
          </Card>
        </>
      )}

      {data.status === 'COMPLETED' && (
        <>
          <Title>Job completed 🎉</Title>
          <Subtitle>How was the experience?</Subtitle>
          <PrimaryButton label="Rate your helper" onPress={() => navigation.replace('Rating', { bookingId })} />
        </>
      )}

      {data.status === 'CANCELLED' && (
        <>
          <Title>Booking cancelled</Title>
          <PrimaryButton label="Back to Home" onPress={() => navigation.reset({ index: 0, routes: [{ name: 'Home' }] })} />
        </>
      )}
    </Screen>
  );
}
