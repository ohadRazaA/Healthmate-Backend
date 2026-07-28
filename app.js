import express from 'express';
import { configDotenv } from "dotenv";
import cors from "cors";
import helmet from "helmet";
import dbConnection from './config/db.js';
import { validateEnv } from "./utils/validateEnv.js";
import authRoutes from "./routes/authRoutes.js";
import vitalRoutes from "./routes/Health/vitalRoutes.js";
import reportRoutes from "./routes/Health/reportRoutes.js";
import predictionRoutes from "./routes/Health/predictionRoutes.js";
import userRoutes from "./routes/userRoutes.js";

configDotenv();

validateEnv();

const app = express();
app.use(helmet())
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(async (req, res, next) => {
  try {
    await dbConnection();
    next();
  } catch (error) {
    res.status(503).json({
      success: false,
      message: "Database connection is not available right now. Please try again in a moment.",
    });
  }
});


app.use("/api/auth", authRoutes);

app.use("/api/health", vitalRoutes);
app.use("/api/health", reportRoutes);
app.use("/api/health", predictionRoutes);
app.use("/api/health", userRoutes);



app.get("/", (req, res) => {
  res.send("SERVER UP");
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`server is running on port: ${PORT}`));

export default app;