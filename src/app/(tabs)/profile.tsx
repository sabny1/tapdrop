import React from 'react';
import { TabScreen } from '../../components/TabScreen';
import { ProfileScreen } from '../../screens/ProfileScreen';

/** Tab Profile: wallet yang login, saldo, dan logout. */
export default function ProfileTab() {
  return (
    <TabScreen>
      <ProfileScreen />
    </TabScreen>
  );
}
