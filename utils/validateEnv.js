const REQUIRED_ENV_VARS = [
  "JWT_PRIVATE_KEY",
  "EMAIL",
  "APP_PASSWORD",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "OPENROUTER_API_KEY",
];
 
export function validateEnv() {
  const missing = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
 
  if (missing.length > 0) {
    console.error(
      `\n[startup] Missing required environment variable(s): ${missing.join(", ")}\n` +
        `[startup] Check your .env file (see .env.example) or your Vercel project's env settings.\n`
    );
    throw new Error(
      `Missing required environment variable(s): ${missing.join(", ")}`
    );
  }
}