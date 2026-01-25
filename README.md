☀️ ShamsAI-MERN
AI-Powered Solar Panel Health & Telemetry Monitoring System
ShamsAI is a production-grade MERN stack application designed specifically for the Middle Eastern solar energy sector. It leverages computer vision to detect dust accumulation (soiling) on solar panels and provides real-time telemetry updates, including an immersive sandstorm simulation mode for emergency response training.

🚀 Key Features
AI Dust Detection: Upload panel photos to generate an AI Heatmap that identifies efficiency loss due to dust.

Immersive Sandstorm Simulation: A global state toggle that shifts the UI into a "Protective Standby" mode with visual sepia filters.

Real-time Telemetry: Live polling for wind speed, temperature, and grid status.

Automated Alert Logging: Smart logging (using useRef gating) to record sandstorm events without flooding the database.

Historical Analytics: Exportable CSV reports for inspection logs and environmental alerts.

Component: Technology
Frontend: "React (Vite), CSS3 (Immersive Filters), Lucide React"
Backend: "Node.js, Express.js"
Database: MongoDB Atlas
Storage: Cloudinary API (Image Hosting)
Deployment: "Rener (Frontend), Render (Backend)"
