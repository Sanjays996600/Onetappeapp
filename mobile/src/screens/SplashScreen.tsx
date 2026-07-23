// ============================================================================
// SCREEN 0: Splash — the OneTappe logo screen shown while the app decides
// where to send the user:
//   * no saved token            -> PhoneLogin
//   * token but profile pending -> Signup (server tells us via /users/me)
//   * token + profile complete  -> Home
// ============================================================================
import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, getToken } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Splash'>;

interface Me {
  id: string;
  fullName: string | null;
  profileComplete: boolean;
}

export default function SplashScreen({ navigation }: Props) {
  useEffect(() => {
    (async () => {
      try {
        const token = await getToken();
        if (!token) {
          navigation.reset({ index: 0, routes: [{ name: 'PhoneLogin' }] });
          return;
        }
        const me = await api.get<Me>('/users/me');
        if (me.profileComplete) {
          navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
        } else if (me.fullName) {
          // Sign-up form done, address still missing.
          navigation.reset({ index: 0, routes: [{ name: 'AddressSetup' }] });
        } else {
          navigation.reset({ index: 0, routes: [{ name: 'Signup' }] });
        }
      } catch {
        // Token invalid/expired — client.ts already cleared it.
        navigation.reset({ index: 0, routes: [{ name: 'PhoneLogin' }] });
      }
    })();
  }, [navigation]);

  return (
    <View style={styles.container}>
      <Text style={styles.logo}>OneTappe</Text>
      <Text style={styles.tagline}>Home services in one tap</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  logo: { fontSize: 40, fontWeight: '800', color: '#fff', letterSpacing: 1 },
  tagline: { color: '#CFE0F0', marginTop: 8, fontSize: 15 },
});
