import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { HistoryDetailScreen } from '../../screens/HistoryDetailScreen';

/** Struk satu transaksi dari tab History. `signature`: signature transaksinya. */
export default function HistoryEntryRoute() {
  const { signature } = useLocalSearchParams<{ signature: string }>();
  return <HistoryDetailScreen signature={typeof signature === 'string' ? signature : ''} />;
}
