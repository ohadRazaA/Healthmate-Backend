import pdfParse from "pdf-parse";

const MIN_USEFUL_CHARS = 40;
const MAX_CHARS_SENT = 12000;
const MAX_FALLBACK_PAGES = 30;

async function extractWithPdfParse(buffer) {
    const parsed = await pdfParse(buffer);
    return (parsed.text || "").trim();
}

async function extractWithPdfjsFallback(buffer) {
    const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");

    const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(buffer),
        stopAtErrors: false, // keep reconstructing the doc instead of throwing on a bad xref
        disableFontFace: true, // we only need text, not rendering
        isEvalSupported: false,
    });

    const doc = await loadingTask.promise;
    try {
        let text = "";
        const pageCount = Math.min(doc.numPages, MAX_FALLBACK_PAGES);

        for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
            const page = await doc.getPage(pageNum);
            const content = await page.getTextContent();
            text += content.items.map((item) => item.str || "").join(" ") + "\n";
            if (text.length >= MAX_CHARS_SENT) break;
        }

        return text.trim();
    } finally {
        await doc.destroy().catch(() => {});
    }
}

export async function extractPdfText(buffer) {
    try {
        const text = await extractWithPdfParse(buffer);
        if (text.length >= MIN_USEFUL_CHARS) {
            return { text: text.slice(0, MAX_CHARS_SENT), usable: true };
        }
        // Fell through with too-little text rather than throwing — still worth trying the
        // lenient fallback below rather than giving up here.
    } catch (error) {
        console.warn("pdf-parse failed, retrying with lenient pdfjs fallback:", error.message);
    }

    try {
        const fallbackText = await extractWithPdfjsFallback(buffer);
        if (fallbackText.length >= MIN_USEFUL_CHARS) {
            return { text: fallbackText.slice(0, MAX_CHARS_SENT), usable: true };
        }
        return { text: "", usable: false };
    } catch (fallbackError) {
        console.error("Lenient pdfjs fallback also failed:", fallbackError.message);
        return { text: "", usable: false };
    }
}