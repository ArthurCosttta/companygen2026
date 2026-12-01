import { readImageFileAsDataUrl } from '@/components/views/storefront';
import { uploadStorefrontMediaDataUrl } from '@/components/views/storefront/storefront-utils';

export async function uploadOnboardingCatalogPhoto(options: {
  file: File;
  ownerId?: string;
  sku: string;
}): Promise<string> {
  const dataUrl = await readImageFileAsDataUrl(options.file);
  const safeSku = options.sku.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  const assetUrl = await uploadStorefrontMediaDataUrl({
    ownerId: options.ownerId,
    dataUrl,
    slotId: `onboarding_${safeSku}_${Date.now()}`,
  });
  if (!assetUrl || assetUrl.startsWith('data:image/')) {
    throw new Error(`Não foi possível salvar a foto do SKU ${options.sku}. Tente novamente.`);
  }
  return assetUrl;
}
