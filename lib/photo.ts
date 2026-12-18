'use client';
/** A meal photo small enough to store and to send for checking: longest side 720 px, JPEG, under 200k characters. */
export function shrinkPhoto(file: File): Promise<string> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(img.src);
      for (const [side, q] of [[720, 0.7], [560, 0.6], [400, 0.55]] as const) {
        const k = Math.min(1, side / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        const url = c.toDataURL('image/jpeg', q);
        if (url.length <= 200_000) return ok(url);
      }
      fail(new Error('That photo is too large. Try again.'));
    };
    img.onerror = () => fail(new Error('That file isn’t a photo this device can read.'));
    img.src = URL.createObjectURL(file);
  });
}
