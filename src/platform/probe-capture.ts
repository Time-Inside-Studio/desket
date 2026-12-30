type CaptureWindow = { webContents: { capturePage(): Promise<{ isEmpty(): boolean; toPNG(): Buffer }> } };

// Chromium may briefly reject an offscreen capture during window initialization.
export async function captureProbe(window: CaptureWindow): Promise<Buffer> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const image = await window.webContents.capturePage();
      if (image.isEmpty()) throw Error('Diagnostic capture is empty');
      const png = image.toPNG();
      if (!png.length) throw Error('Diagnostic PNG is empty');
      return png;
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  throw Error('Diagnostic capture failed');
}
