import { createWorker, PSM } from "tesseract.js";

export interface ScanProgress {
  status: string;
  progress: number; // 0..1
}

export interface ScanResult {
  rawText: string;
  cleanedMrz: string;
}

/**
 * Run OCR on a passport image, tuned for the machine-readable zone (MRZ).
 * The MRZ is a monospaced, high-contrast block at the bottom of the page,
 * so we crop the lower portion before recognition to reduce noise.
 */
export async function scanPassportImage(
  image: HTMLImageElement | HTMLCanvasElement | string,
  onProgress?: (p: ScanProgress) => void,
): Promise<ScanResult> {
  // Crop to the bottom ~30% of the image where the MRZ sits.
  const canvas = await cropToMrzRegion(image);
  const dataUrl = canvas.toDataURL("image/png");

  const worker = await createWorker("eng", 1, {
    logger: (m: { status: string; progress: number }) => {
      if (onProgress && typeof m.progress === "number") {
        onProgress({ status: m.status, progress: m.progress });
      }
    },
  });

  try {
    // MRZ is uppercase monospaced; restrict the charset to cut confusion.
    await worker.setParameters({
      tessedit_char_whitelist:
        "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<",
      preserve_interword_spaces: "1",
    });
    // Treat the crop as a single block of text (the two MRZ lines).
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    });

    const { data } = await worker.recognize(dataUrl);
    const rawText = (data.text ?? "").trim();
    return { rawText, cleanedMrz: "" };
  } finally {
    await worker.terminate();
  }
}

async function cropToMrzRegion(
  image: HTMLImageElement | HTMLCanvasElement | string,
): Promise<HTMLCanvasElement> {
  let img: HTMLImageElement;
  if (typeof image === "string") {
    img = await loadImage(image);
  } else if (image instanceof HTMLImageElement) {
    img = image;
  } else {
    // Already a canvas; assume it's already cropped.
    return image as HTMLCanvasElement;
  }

  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const cropTop = Math.floor(h * 0.68); // bottom 32%
  const cropH = h - cropTop;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = cropH;
  const ctx = canvas.getContext("2d")!;
  // Grayscale + contrast boost helps Tesseract on MRZ.
  ctx.drawImage(img, 0, cropTop, w, cropH, 0, 0, w, cropH);
  try {
    const imgData = ctx.getImageData(0, 0, w, cropH);
    const px = imgData.data;
    for (let i = 0; i < px.length; i += 4) {
      const gray = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      const contrast = ((gray / 255 - 0.5) * 1.6 + 0.5) * 255;
      const v = Math.max(0, Math.min(255, contrast));
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Security taint on cross-origin images — fall back to unprocessed crop.
  }
  return canvas;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}
