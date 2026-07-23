// ============================================================================
// SCREEN 4: Address setup — auto-detects the map location via GPS (the user
// can adjust), then collects flat no, society name, nearby landmark, pincode.
// Saving the first address completes onboarding -> Home screen.
//
// NOTE(maps): this build shows detected coordinates as text. To render a
// draggable-pin map, add react-native-maps and bind region -> setCoords; the
// payload sent to the API stays identical.
// ============================================================================
import React, { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import * as Location from 'expo-location';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, ApiClientError } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { Card, ErrorText, Field, PrimaryButton, Screen, Subtitle, Title } from '../components/ui';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'AddressSetup'>;

export default function AddressSetupScreen({ navigation }: Props) {
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(true);
  const [flatNo, setFlatNo] = useState('');
  const [societyName, setSocietyName] = useState('');
  const [landmark, setLandmark] = useState('');
  const [pincode, setPincode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-select the address location from device GPS on mount.
  useEffect(() => {
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          setError('Location permission denied — enter your pincode and we will use area lookup.');
          return;
        }
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      } catch {
        setError('Could not detect location automatically.');
      } finally {
        setLocating(false);
      }
    })();
  }, []);

  const canSubmit = !!coords && flatNo.trim().length > 0 && societyName.trim().length >= 2 && /^\d{6}$/.test(pincode);

  async function submit() {
    if (!coords) return;
    setError(null);
    setLoading(true);
    try {
      await api.post('/addresses', {
        latitude: coords.lat,
        longitude: coords.lng,
        flatNo: flatNo.trim(),
        societyName: societyName.trim(),
        landmark: landmark.trim() || undefined,
        pincode,
        label: 'Home',
      });
      // Onboarding complete — automatic move to Home.
      navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Could not save the address.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled">
        <Title>Where do you need help?</Title>
        <Subtitle>We detected your location. Confirm the details below.</Subtitle>

        <Card>
          <Text style={{ fontWeight: '600', color: colors.text }}>📍 Detected location</Text>
          <Text style={{ color: colors.textMuted, marginTop: 4 }}>
            {locating
              ? 'Detecting…'
              : coords
                ? `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
                : 'Not available — check permissions'}
          </Text>
        </Card>

        <Field label="Flat / House no." value={flatNo} onChangeText={setFlatNo} placeholder="B-204" />
        <Field label="Society / Building name" value={societyName} onChangeText={setSocietyName} placeholder="Green Meadows" />
        <Field label="Nearby landmark (optional)" value={landmark} onChangeText={setLandmark} placeholder="Opp. City Mall" />
        <Field
          label="Pincode"
          value={pincode}
          onChangeText={(t) => setPincode(t.replace(/\D/g, ''))}
          keyboardType="number-pad"
          maxLength={6}
          placeholder="560001"
        />
        <ErrorText message={error} />
        <PrimaryButton label="Save & Continue" onPress={submit} disabled={!canSubmit} loading={loading} />
      </ScrollView>
    </Screen>
  );
}
