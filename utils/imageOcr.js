import os from "os";
import { createWorker } from "tesseract.js";

const MIN_USABLE_CHARS = 20;

export async function extractImageText(filePath) {
    let worker;
    try {
        worker = await createWorker("eng", 1, { cachePath: os.tmpdir() });
        const { data } = await worker.recognize(filePath);
        const text = (data?.text || "").trim();

        return {
            text,
            usable: text.length >= MIN_USABLE_CHARS,
        };
    } catch (error) {
        console.error("Image OCR failed:", error.message);
        return { text: "", usable: false };
    } finally {
        if (worker) {
            await worker.terminate().catch(() => {});
        }
    }
}