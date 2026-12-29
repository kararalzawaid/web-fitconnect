import type { Page } from "@playwright/test";

export async function syntheticJpeg(page: Page, color: string, width = 20, height = 30) {
  const data = await page.evaluate(({ color, width, height }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width * 0.1, height * 0.1);
    context.fillStyle = '#000';
    context.fillRect(width * 0.9, height * 0.9, width * 0.1, height * 0.1);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  }, { color, width, height });
  return Buffer.from(data, "base64");
}

export async function choosePhoto(page: Page, angle: string, color = "#006c68") {
  await page.getByLabel(`Choose ${angle} photo`).setInputFiles({
    name: `${angle}.jpg`, mimeType: "image/jpeg", buffer: await syntheticJpeg(page, color),
  });
}
