import multer from "multer";

// Memory storage: files are held in memory as a Buffer (req.file.buffer) and streamed
// straight to Cloudinary in the controller. This avoids relying on a local "./upload"
// folder (which didn't exist, so the previous disk storage config would have failed on
// first use) and also works on serverless hosts like Vercel, where the filesystem is
// read-only outside of /tmp.
const storage = multer.memoryStorage();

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
