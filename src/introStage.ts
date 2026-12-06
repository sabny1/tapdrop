import { createContext, useContext } from 'react';

/**
 * intro: layar pembuka masih menutupi app; leaving: intro sedang memudar dan isi app muncul;
 * app: intro sudah dilepas.
 */
export type IntroStage = 'intro' | 'leaving' | 'app';

export const IntroStageContext = createContext<IntroStage>('app');

/** Tahap intro saat ini; layar memakainya untuk menahan animasi masuknya sampai intro selesai. */
export function useIntroStage() {
  return useContext(IntroStageContext);
}

/**
 * true kalau intro menahan logonya selama memudar, lalu layar login menggantinya dengan salinan
 * identik saat intro dilepas (lihat IntroSplash `holdLogo`). Diputuskan sekali saat intro mulai pergi.
 */
export const IntroHoldsLogoContext = createContext(false);

export function useIntroHoldsLogo() {
  return useContext(IntroHoldsLogoContext);
}
