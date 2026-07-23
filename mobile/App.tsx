// ============================================================================
// App entry — navigation container + the global auth gate.
// The Splash screen decides the initial route; a 401 from any API call
// resets the stack back to PhoneLogin via setUnauthorizedHandler.
// ============================================================================
import React, { useEffect, useRef } from 'react';
import { NavigationContainer, NavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { setUnauthorizedHandler } from './src/api/client';
import { RootStackParamList } from './src/navigation/types';
import SplashScreen from './src/screens/SplashScreen';
import PhoneLoginScreen from './src/screens/PhoneLoginScreen';
import OtpVerifyScreen from './src/screens/OtpVerifyScreen';
import SignupScreen from './src/screens/SignupScreen';
import AddressSetupScreen from './src/screens/AddressSetupScreen';
import HomeScreen from './src/screens/HomeScreen';
import PackageSelectScreen from './src/screens/PackageSelectScreen';
import SlotSelectScreen from './src/screens/SlotSelectScreen';
import PaymentScreen from './src/screens/PaymentScreen';
import TrackingScreen from './src/screens/TrackingScreen';
import RatingScreen from './src/screens/RatingScreen';
import ProfileScreen from './src/screens/ProfileScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App() {
  const navRef = useRef<NavigationContainerRef<RootStackParamList>>(null);

  // Session expiry anywhere in the app -> back to login.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      navRef.current?.reset({ index: 0, routes: [{ name: 'PhoneLogin' }] });
    });
  }, []);

  return (
    <NavigationContainer ref={navRef}>
      <StatusBar style="dark" />
      <Stack.Navigator initialRouteName="Splash" screenOptions={{ headerShown: false }}>
        {/* Stage 0: boot */}
        <Stack.Screen name="Splash" component={SplashScreen} />
        {/* Stage 1: auth */}
        <Stack.Screen name="PhoneLogin" component={PhoneLoginScreen} />
        <Stack.Screen name="OtpVerify" component={OtpVerifyScreen} />
        {/* Stage 2: onboarding */}
        <Stack.Screen name="Signup" component={SignupScreen} />
        <Stack.Screen name="AddressSetup" component={AddressSetupScreen} />
        {/* Stage 3: main app */}
        <Stack.Screen name="Home" component={HomeScreen} />
        <Stack.Screen name="PackageSelect" component={PackageSelectScreen} options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="SlotSelect" component={SlotSelectScreen} options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="Payment" component={PaymentScreen} options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="Tracking" component={TrackingScreen} />
        <Stack.Screen name="Rating" component={RatingScreen} />
        <Stack.Screen name="Profile" component={ProfileScreen} options={{ headerShown: true, title: '' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
