import { createContext, useContext } from 'react';

export const STAGE_BG_8K = '/assets/brand-welcome/BG_NEW_8K.jpg';
export const STAGE_BG_FHD = '/assets/brand-welcome/BG_NEW_FHD.jpg';

export const EmbeddedPreviewContext = createContext<boolean>(false);

export function useIsEmbeddedPreview(): boolean {
  return useContext(EmbeddedPreviewContext);
}
