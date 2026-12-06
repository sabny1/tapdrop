import React from 'react';
import { TabScreen } from '../../components/TabScreen';
import { BuyerScreen } from '../../screens/BuyerScreen';

/** Tab Pay: tap stiker NFC, lalu bayar dengan token apa saja. */
export default function PayTab() {
  return (
    <TabScreen>
      <BuyerScreen />
    </TabScreen>
  );
}
