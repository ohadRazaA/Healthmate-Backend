import mongoose from "mongoose";

let cached = global._mongooseConn;
if (!cached) {
  cached = global._mongooseConn = { conn: null, promise: null };
}
 
const dbConnection = async () => {
  if (cached.conn) {
    return cached.conn;
  }
 
  if (!process.env.URI) {
    throw new Error("URI is not set. Add your MongoDB connection string to the environment variables.");
  }
 
  if (!cached.promise) {
    const opts = {
      // Fail fast instead of hanging until Vercel kills the function — a hung connect() is
      // what turns into an opaque "network error" on the frontend with no useful log.
      serverSelectionTimeoutMS: 8000,
      socketTimeoutMS: 20000,
      // Serverless functions are short-lived; a small pool avoids opening more sockets than
      // a single invocation could ever use, which helps stay under Atlas's connection cap
      // when many Lambda containers are warm at once.
      maxPoolSize: 5,
      minPoolSize: 0,
      bufferCommands: false,
    };
 
    cached.promise = mongoose
      .connect(process.env.URI, opts)
      .then((m) => {
        console.log("db connected");
        return m;
      })
      .catch((err) => {
        // Important: clear the cached promise on failure so the NEXT request retries a fresh
        // connect() instead of permanently caching a rejected promise for the life of the
        // warm container.
        cached.promise = null;
        console.error("db connection error:", err.message);
        throw err;
      });
  }
 
  cached.conn = await cached.promise;
  return cached.conn;
};
 
export default dbConnection;