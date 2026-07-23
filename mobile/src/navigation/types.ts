// ============================================================================
// Navigation route map — every screen and the params it receives.
// Screens are grouped by journey stage (matches the product flow document).
// ============================================================================
export type RootStackParamList = {
  // Stage 0: boot
  Splash: undefined;

  // Stage 1: auth
  PhoneLogin: undefined;
  OtpVerify: { phone: string };

  // Stage 2: onboarding (new users only)
  Signup: undefined;
  AddressSetup: undefined;

  // Stage 3: main app
  Home: undefined;
  PackageSelect: { serviceId: string; serviceName: string };
  SlotSelect: { packageId: string; packageName: string; priceInr: number };
  Payment: { bookingId: string; amountInr: number };
  Tracking: { bookingId: string };
  Rating: { bookingId: string };
  Profile: undefined;
};
