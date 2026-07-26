import multer from "multer";
import os from "os";
import path from "path";
import crypto from "crypto";

// Disk storage instead of memoryStorage: multer streams the incoming file straight to a temp
// file as it parses the multipart body, instead of buffering the whole thing as a Buffer in
// process heap. Under concurrent uploads (or large PDFs), memoryStorage's peak RAM usage scales
// with concurrent-uploads × file-size; disk storage's doesn't, since the filesystem — not the
// Node heap — absorbs the bytes in flight. The controller (reportController.uploadReport) reads
// from `req.file.path` and deletes the temp file once it's done with it.
//
// `os.tmpdir()` resolves to `/tmp` on both a normal Linux server AND on Vercel's Node runtime —
// /tmp is writable there (ephemeral per invocation), so this works unchanged on Vercel; it's
// exactly what /tmp is for. (Everywhere else in the filesystem is read-only on Vercel, which is
// why memoryStorage was used originally — but /tmp specifically was never the problem.)
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, os.tmpdir()),
    filename: (req, file, cb) => {
        const uniqueName = `healthmate-${Date.now()}-${crypto.randomUUID()}${path.extname(file.originalname)}`;
        cb(null, uniqueName);
    },
});

const ALLOWED_MIME_TYPES = [
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
];

const upload = multer({
    storage,
    limits: {
        fileSize: 10 * 1024 * 1024, // 10MB
    },
    fileFilter: (req, file, cb) => {
        if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error("Unsupported file type. Please upload a PDF, JPG, PNG, or WEBP file."));
        }
    },
});

export default upload;
