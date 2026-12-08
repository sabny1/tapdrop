import React from 'react';
import { TabScreen } from '../../components/TabScreen';
import { HistoryScreen } from '../../screens/HistoryScreen';

/** Tab History: pembayaran USDC wallet ini, masuk dan keluar, dibaca dari blockchain. */
export default function HistoryTab() {
  return (
    <TabScreen>
      <HistoryScreen />
    </TabScreen>
  );
}
