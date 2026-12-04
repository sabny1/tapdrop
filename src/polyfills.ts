// Harus di-import paling pertama (lihat index.ts).
// web3.js butuh crypto.getRandomValues dan Buffer, yang tidak ada bawaan di Hermes.
import 'react-native-get-random-values';
import { Buffer } from 'buffer';

if (typeof (globalThis as any).Buffer === 'undefined') {
  (globalThis as any).Buffer = Buffer;
}
