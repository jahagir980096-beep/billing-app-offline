/**
 * Compresses an uploaded Shop Photo / Logo image on the client into a lightweight
 * data URL suitable for fast Firestore sync and crisp pure-white bill printing
 * without adding heavy media bloat.
 */
export async function compressShopLogoFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, or WebP).');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode selected image.'));
    el.src = dataUrl;
  });

  const maxSide = 260;
  const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round((img.width || maxSide) * scale));
  const height = Math.max(1, Math.round((img.height || maxSide) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  // Fill crisp pure white backdrop so transparent images print cleanly on white bills
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const jpeg = canvas.toDataURL('image/jpeg', 0.86);
  if (jpeg.length > 90_000) {
    return canvas.toDataURL('image/jpeg', 0.7);
  }
  return jpeg;
}
