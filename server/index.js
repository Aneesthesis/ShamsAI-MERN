require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const multer = require("multer");
const axios = require("axios");
const cloudinary = require("cloudinary").v2;
const { CloudinaryStorage } = require("multer-storage-cloudinary");

const app = express();

// --- 1. MIDDLEWARE ---
app.use(cors());
app.use(express.json());

// --- 2. CLOUDINARY CONFIGURATION ---
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// --- 3. MULTER & STORAGE CONFIGURATION (Moved Up) ---
// This must be defined BEFORE the routes that use it
const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: {
    folder: "vision2030_inspections",
    allowed_formats: ["jpg", "png", "jpeg", "webp"], // Added webp support
    resource_type: "auto",
  },
});

const upload = multer({ storage });

// --- 4. DATABASE MODELS ---
mongoose
  .connect(
    process.env.MONGODB_URI || "mongodb://localhost:27017/vision2030_datavault",
  )
  .then(() => console.log("Connected to Vision 2030 Data Vault"))
  .catch((err) => console.error("MongoDB Connection Error:", err));

const Inspection = mongoose.model(
  "Inspection",
  new mongoose.Schema({
    imagePath: String,
    dustLevel: Number,
    status: String,
    timestamp: { type: Date, default: Date.now },
    location: { type: String, default: "NEOM Sector 4" },
  }),
);

const AlertLog = mongoose.model(
  "AlertLog",
  new mongoose.Schema({
    type: { type: String, default: "SANDSTORM" },
    severity: { type: String, default: "CRITICAL" },
    windSpeed: Number,
    timestamp: { type: Date, default: Date.now },
    location: { type: String, default: "NEOM Sector 4" },
  }),
);

// --- 5. ROUTES ---

// Save a new inspection (Uploads to Cloudinary)
app.post("/api/inspections", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) {
      return res
        .status(400)
        .json({ error: "No image file provided or invalid format" });
    }

    const newInspection = new Inspection({
      imagePath: req.file.path, // The Cloudinary URL
      dustLevel: req.body.dustLevel,
      status: req.body.status,
    });

    await newInspection.save();
    res.status(201).json(newInspection);
  } catch (err) {
    console.error("Upload Route Error:", err);
    res.status(500).json({ error: "Server failed to process upload" });
  }
});

app.get("/api/inspections", async (req, res) => {
  try {
    const history = await Inspection.find().sort({ timestamp: -1 }).limit(10);
    res.json(history);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch history" });
  }
});

app.post("/api/alerts", async (req, res) => {
  try {
    const newAlert = new AlertLog({
      windSpeed: req.body.windSpeed,
      location: req.body.location,
    });
    await newAlert.save();
    res.status(201).json({ message: "Alert logged successfully" });
  } catch (err) {
    res.status(500).json({ error: "Failed to log alert" });
  }
});

app.get("/api/alerts", async (req, res) => {
  try {
    const alerts = await AlertLog.find().sort({ timestamp: -1 }).limit(10);
    res.json(alerts);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch alerts" });
  }
});

app.get("/api/telemetry", async (req, res) => {
  const API_KEY = process.env.WEATHER_API_KEY;
  const city = "Tabuk";

  try {
    const url = `https://api.openweathermap.org/data/2.5/weather?q=${city}&units=metric&appid=${API_KEY}`;
    const response = await axios.get(url);
    const { main, wind, name } = response.data;

    const isSandstorm = wind.speed > 12 && main.humidity < 20;
    let systemAction = isSandstorm
      ? "EMERGENCY STOW: PROTECTIVE MODE ACTIVE"
      : wind.speed > 8
        ? "MONITORING WIND LEVELS"
        : "NORMAL OPERATIONS";

    res.json({
      location: `${name}, KSA (NEOM Region)`,
      grid_status: isSandstorm ? "PROTECTIVE STANDBY" : "ONLINE",
      weather: {
        temperature: Math.round(main.temp),
        wind_speed: wind.speed,
        humidity: main.humidity,
      },
      isSandstorm,
      risk_assessment: isSandstorm
        ? "CRITICAL"
        : wind.speed > 8
          ? "ELEVATED"
          : "LOW",
      recommended_action: systemAction,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ error: "Weather API unavailable" });
  }
});

// DELETE ROUTES
app.delete("/api/inspections", async (req, res) => {
  await Inspection.deleteMany({});
  res.json({ message: "Inspection history cleared" });
});

app.delete("/api/alerts", async (req, res) => {
  await AlertLog.deleteMany({});
  res.json({ message: "Alert logs cleared" });
});

// --- 6. START SERVER ---
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
