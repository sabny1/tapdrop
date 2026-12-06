import React from 'react';
import { TabScreen } from '../../components/TabScreen';
import { MerchantScreen } from '../../screens/MerchantScreen';

/** Tab Receive: tulis tagihan ke stiker NFC dan tunggu pembayaran masuk. */
export default function ReceiveTab() {
  return (
    <TabScreen>
      <MerchantScreen />
    </TabScreen>
  );
}
