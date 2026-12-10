import React, { useEffect, useRef } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Button, colors, styles } from '../ui';

/**
 * Kotak kamera untuk membaca QR tagihan. Kameranya hanya hidup selama komponen ini terpasang, jadi pemakainya
 * melepasnya begitu layar ditinggalkan. `onScanned` dipanggil sekali.
 */
export function QrScanner(props: { onScanned: (data: string) => void; onError: (message: string) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const asked = useRef(false);
  const done = useRef(false);

  // Izin diminta langsung: pengguna baru saja menekan "Scan QR".
  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || asked.current) return;
    asked.current = true;
    void requestPermission();
  }, [permission, requestPermission]);

  return (
    <View style={s.frame}>
      {permission?.granted ? (
        <>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => {
              if (done.current) return;
              done.current = true;
              props.onScanned(data);
            }}
            onMountError={() => props.onError('The camera could not start. Use Tap to pay.')}
          />
          <View style={[s.corner, s.topLeft]} />
          <View style={[s.corner, s.topRight]} />
          <View style={[s.corner, s.bottomLeft]} />
          <View style={[s.corner, s.bottomRight]} />
        </>
      ) : permission ? (
        <View style={s.denied}>
          <Text style={[styles.subtitle, { textAlign: 'center' }]}>Allow the camera to scan the merchant’s code.</Text>
          <Button
            title={permission.canAskAgain ? 'Allow camera' : 'Open settings'}
            variant="secondary"
            onPress={() => void (permission.canAskAgain ? requestPermission() : Linking.openSettings())}
          />
        </View>
      ) : null}
    </View>
  );
}

const CORNER = 34;
const INSET = 20;

const s = StyleSheet.create({
  frame: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#000000',
    overflow: 'hidden',
  },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: colors.ink },
  topLeft: { top: INSET, left: INSET, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: 14 },
  topRight: { top: INSET, right: INSET, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: 14 },
  bottomLeft: { bottom: INSET, left: INSET, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: 14 },
  bottomRight: { bottom: INSET, right: INSET, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: 14 },
  denied: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
});
