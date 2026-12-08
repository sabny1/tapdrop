import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { AssetDetailScreen } from '../../screens/AssetDetailScreen';

/** Detail satu koin. `id`: "sol" untuk SOL native, alamat mint untuk token lain. */
export default function AssetRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AssetDetailScreen id={typeof id === 'string' ? id : ''} />;
}
