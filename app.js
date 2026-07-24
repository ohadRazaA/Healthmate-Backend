import express from 'express';
import { configDotenv } from "dotenv";
import cors from "cors";
import dbConnection from './config/db.js';
import authRoutes from "./routes/authRoutes.js";
import vitalRoutes from "./routes/Health/vitalRoutes.js";
import reportRoutes from "./routes/Health/reportRoutes.js";
import predictionRoutes from "./routes/Health/predictionRoutes.js";
import userRoutes from "./routes/userRoutes.js";

configDotenv();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
dbConnection();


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