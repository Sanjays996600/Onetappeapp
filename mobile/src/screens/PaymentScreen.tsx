// ============================================================================
// SCREEN 8: Payment — creates the gateway order, opens checkout, confirms.
// ----------------------------------------------------------------------------
// PRODUCTION: replace `openMockCheckout` with the real Razorpay SDK
// (react-native-razorpay). The order/confirm API calls stay exactly the same:
//   1. POST /payments/order   -> { orderId, amountInr, keyId }
//   2. RazorpayCheckout.open({ key: keyId, order_id: orderId, ... })
//   3. POST /payments/confirm -> server verifies the HMAC signature
// After confirm succeeds the server starts assigning a nearby gig worker and
// the app moves to the Tracking screen.
// ============================================================================
import React, { useState } from 'react';
import { Text } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { api, ApiClientError } from '../api/client';
import { RootStackParamList } from '../navigation/types';
import { Card, ErrorText, PrimaryButton, Screen, Subtitle, Title } from '../components/ui';
import { colors } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Payment'>;

interface OrderResponse {
  orderId: string;
  amountInr: number;
  keyId: string;
}

// DEV-ONLY stand-in for the gateway SDK. Returns fake payment credentials —
// the backend will reject them unless it's configured with matching test
// secrets. Swap for react-native-razorpay before release.
async function openMockCheckout(order: OrderResponse): Promise<{ paymentId: string; signature: string }> {
  return { paymentId: `pay_dev_${Date.now()}`, signature: 'dev-signature-replace-with-sdk' };
}

export default function PaymentScreen({ navigation, route }: Props) {
  const { bookingId, amountInr } = route.params;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setError(null);
    setLoading(true);
    try {
      // 1) Server-side order (amount comes from the booking, not from here).
      const order = await api.post<OrderResponse>('/payments/order', { bookingId });

      // 2) Gateway checkout (mock in dev).
      const result = await openMockCheckout(order);

      // 3) Server-side signature verification & settlement.
      await api.post('/payments/confirm', {
        orderId: order.orderId,
        paymentId: result.paymentId,
        signature: result.signature,
      });

      // Payment done — server is now finding a worker within 5 km.
      navigation.reset({ index: 0, routes: [{ name: 'Home' }, { name: 'Tracking', params: { bookingId } }] });
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Payment failed. You have not been charged.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <Title>Payment</Title>
      <Subtitle>Complete the payment to confirm your booking.</Subtitle>
      <Card>
        <Text style={{ fontSize: 15, color: colors.textMuted }}>Amount payable</Text>
        <Text style={{ fontSize: 32, fontWeight: '800', color: colors.text, marginTop: 4 }}>₹{amountInr}</Text>
      </Card>
      <ErrorText message={error} />
      <PrimaryButton label={`Pay ₹${amountInr}`} onPress={pay} loading={loading} />
    </Screen>
  );
}
