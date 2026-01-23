import React, { useState, useEffect, useRef, useCallback } from "react";

const App = () => {
  // --- State Management ---
  const [telemetry, setTelemetry] = useState(null);
  const [image, setImage] = useState(null);
  const [heatmap, setHeatmap] = useState(null);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [analysis, setAnalysis] = useState({ dust: 0, status: "WAITING" });
  const [loading, setLoading] = useState(false);
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const [history, setHistory] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [isSimulated, setIsSimulated] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [appError, setAppError] = useState(null);

  // --- REFS ---
  // This ref prevents the infinite logging loop during sandstorms
  const lastLoggedStorm = useRef(false);

  // --- 1. Stable Data Fetching ---

  const fetchTelemetry = useCallback(async () => {
    try {
      const res = await fetch(
        `${import.meta.env.VITE_APP_API_BASE_URL}/telemetry`,
      );
      if (!res.ok) throw new Error("Telemetry connection lost");
      let data = await res.json();

      if (isSimulated) {
        data = {
          ...data,
          isSandstorm: true,
          grid_status: "PROTECTIVE STANDBY",
          weather: { ...data.weather, wind_speed: 48, humidity: 12 },
          risk_assessment: "CRITICAL: SIMULATED STORM ACTIVE",
        };
      }
      setTelemetry(data);
      setAppError(null);
    } catch (err) {
      setAppError(err.message);
    }
  }, [isSimulated]);

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch(
        `${import.meta.env.VITE_APP_API_BASE_URL}/inspections`,
      );
      if (!res.ok) throw new Error("Could not load history");
      const data = await res.json();
      setHistory(data);
    } catch (err) {
      setAppError(err.message);
    }
  }, []);

  const fetchAlerts = useCallback(async () => {
    try {
      const res = await fetch(
        `${import.meta.env.VITE_APP_API_BASE_URL}/alerts`,
      );
      if (!res.ok) throw new Error("Could not load alerts");
      const data = await res.json();
      setAlerts(data);
    } catch (err) {
      setAppError(err.message);
    }
  }, []);

  // --- 2. Lifecycle Effects ---

  // Main polling effect
  useEffect(() => {
    fetchTelemetry();
    fetchHistory();
    fetchAlerts();
    const interval = setInterval(fetchTelemetry, 5000);
    return () => clearInterval(interval);
  }, [fetchTelemetry, fetchHistory, fetchAlerts]);

  // Sandstorm Logging Logic (FIXED: Uses a Ref to prevent continuous POST requests)
  useEffect(() => {
    if (telemetry?.isSandstorm) {
      if (!lastLoggedStorm.current) {
        const logSandstorm = async () => {
          try {
            await fetch(`${import.meta.env.VITE_APP_API_BASE_URL}/alerts`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                windSpeed: telemetry.weather.wind_speed,
                location: telemetry.location,
              }),
            });
            lastLoggedStorm.current = true; // Gate closed
            fetchAlerts();
          } catch (err) {
            setAppError("Failed to log sandstorm alert");
          }
        };
        logSandstorm();
      }
    } else {
      // Reset gate when storm ends so the next storm can be logged
      lastLoggedStorm.current = false;
    }
  }, [
    telemetry?.isSandstorm,
    telemetry?.weather?.wind_speed,
    telemetry?.location,
    fetchAlerts,
  ]);

  // --- 3. Image Processing Helpers ---

  const getThumb = (url) => {
    if (!url || !url.includes("cloudinary")) return url;
    return url.replace("/upload/", "/upload/w_100,c_thumb,g_auto/");
  };

  const clearImage = () => {
    setImage(null);
    setHeatmap(null);
    setShowHeatmap(false);
    setAnalysis({ dust: 0, status: "WAITING" });
    setZoomLevel(1);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const downloadCSV = (data, fileName) => {
    if (!data || data.length === 0)
      return alert("No data available to download.");
    const headers = Object.keys(data[0])
      .filter((k) => k !== "_id" && k !== "__v")
      .join(",");
    const rows = data.map((item) =>
      Object.entries(item)
        .filter(([key]) => key !== "_id" && key !== "__v")
        .map(([, value]) => `"${value}"`)
        .join(","),
    );
    const csvContent = [headers, ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.setAttribute(
      "download",
      `${fileName}_${new Date().toLocaleDateString()}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const processImage = async (img, file) => {
    setLoading(true);
    if (!file || file.size === 0) {
      setAppError("File error: The selected file appears to be empty.");
      setLoading(false);
      return;
    }

    setTimeout(async () => {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");
      canvas.width = 300;
      canvas.height = 300;
      ctx.drawImage(img, 0, 0, 300, 300);

      const imageData = ctx.getImageData(0, 0, 300, 300);
      const data = imageData.data;
      let dustPixels = 0;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2];
        const brightness = (r + g + b) / 3;
        const max = Math.max(r, g, b),
          min = Math.min(r, g, b);
        const saturation = max === 0 ? 0 : (max - min) / max;

        const isMutedTan =
          r > 130 && g > 120 && saturation < 0.25 && saturation > 0.05;
        const isDustHaze =
          brightness > 160 && brightness < 210 && saturation < 0.12;
        const isLikelyGround = r > b + 50 && saturation > 0.3;
        const isSky =
          (b > r && b > g && brightness > 150) ||
          (brightness > 210 && saturation < 0.08);

        if ((isMutedTan || isDustHaze) && !isLikelyGround && !isSky) {
          dustPixels++;
          data[i] = 255;
          data[i + 1] = 0;
          data[i + 2] = 0;
        }
      }

      const dustPerc = ((dustPixels / (data.length / 4)) * 100).toFixed(1);
      const status =
        dustPerc > 30
          ? "CRITICAL EFFICIENCY LOSS"
          : dustPerc > 10
            ? "CLEANING REQUIRED"
            : "OPTIMAL";

      ctx.putImageData(imageData, 0, 0);
      setHeatmap(canvas.toDataURL());
      setAnalysis({ dust: dustPerc, status });
      setLoading(false);

      const extension = file.name.split(".").pop();
      const cleanFileName = `solar_${Date.now()}.${extension}`;
      const sanitizedFile = new File([file], cleanFileName, {
        type: file.type,
      });

      const formData = new FormData();
      formData.append("image", sanitizedFile);
      formData.append("dustLevel", dustPerc);
      formData.append("status", status);

      try {
        const response = await fetch(
          `${import.meta.env.VITE_APP_API_BASE_URL}/inspections`,
          {
            method: "POST",
            body: formData,
          },
        );

        if (!response.ok) throw new Error("Server rejected upload");
        const savedData = await response.json();
        if (savedData.imagePath) setImage(savedData.imagePath);
        fetchHistory();
      } catch (err) {
        setAppError(`Cloudinary Upload Failed: ${err.message}`);
      }
    }, 2000);
  };

  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => processImage(img, file);
        img.src = event.target.result;
        setImage(event.target.result);
        setHeatmap(null);
        setShowHeatmap(false);
      };
      reader.readAsDataURL(file);
    }
  };

  const clearData = async (type) => {
    if (window.confirm(`Permanently wipe all ${type} data?`)) {
      try {
        await fetch(`${import.meta.env.VITE_APP_API_BASE_URL}/${type}`, {
          method: "DELETE",
        });
        type === "inspections" ? fetchHistory() : fetchAlerts();
      } catch (err) {
        setAppError(`Failed to clear ${type}`);
      }
    }
  };

  // --- 4. Styles ---

  const styles = {
    container: {
      backgroundColor: "#0f172a",
      color: "#e2e8f0",
      height: "100vh",
      overflowY: "auto",
      overflowX: "hidden",
      display: "flex",
      flexDirection: "column",
      fontFamily: "'Segoe UI', sans-serif",
      padding: "1rem",
      boxSizing: "border-box",
      // Immersive Sandstorm Effect
      filter: isSimulated
        ? "sepia(0.5) hue-rotate(-30deg) saturate(1.4)"
        : "none",
      transition: "filter 1.5s ease-in-out",
    },
    header: {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      borderBottom: "1px solid #334155",
      paddingBottom: "1rem",
      marginBottom: "1rem",
    },
    grid: {
      display: "grid",
      gridTemplateColumns: "1fr",
      gap: "1rem",
      flex: 1,
    },
    card: {
      backgroundColor: "#1e293b",
      padding: "1.2rem",
      borderRadius: "12px",
      border: "1px solid #334155",
      display: "flex",
      flexDirection: "column",
    },
    imageContainer: {
      width: "100%",
      aspectRatio: "16 / 9",
      backgroundColor: "#000",
      borderRadius: "8px",
      overflow: "hidden",
      display: "flex",
      justifyContent: "center",
      alignItems: "center",
      position: "relative",
    },
    tableWrapper: { maxHeight: "250px", overflowY: "auto", marginTop: "1rem" },
    table: { width: "100%", borderCollapse: "collapse" },
    th: {
      position: "sticky",
      top: 0,
      backgroundColor: "#1e293b",
      textAlign: "left",
      color: "#94a3b8",
      padding: "10px",
      fontSize: "0.8rem",
      borderBottom: "1px solid #334155",
      zIndex: 10,
    },
    td: {
      padding: "10px",
      borderBottom: "1px solid #334155",
      fontSize: "0.85rem",
    },
    btn: {
      backgroundColor: "#3b82f6",
      color: "white",
      padding: "8px 16px",
      borderRadius: "6px",
      cursor: "pointer",
      border: "none",
      fontWeight: "bold",
    },
    btnSmall: {
      fontSize: "0.65rem",
      padding: "4px 8px",
      borderRadius: "4px",
      border: "none",
      cursor: "pointer",
      color: "white",
      fontWeight: "bold",
    },
    modal: {
      position: "fixed",
      top: 0,
      left: 0,
      width: "100%",
      height: "100%",
      backgroundColor: "rgba(0, 0, 0, 0.95)",
      display: modalOpen ? "flex" : "none",
      flexDirection: "column",
      zIndex: 4000,
    },
    errorToast: {
      position: "fixed",
      bottom: "20px",
      right: "20px",
      backgroundColor: "#7f1d1d",
      color: "#fca5a5",
      padding: "12px 20px",
      borderRadius: "8px",
      border: "1px solid #ef4444",
      zIndex: 5000,
    },
    footer: {
      marginTop: "2rem",
      paddingTop: "1.5rem",
      borderTop: "1px solid #334155",
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      color: "#94a3b8",
      fontSize: "0.8rem",
      paddingBottom: "1rem",
    },
    visionBadge: {
      display: "flex",
      alignItems: "center",
      gap: "8px",
      border: "1px solid #059669",
      padding: "4px 10px",
      borderRadius: "20px",
      color: "#10b981",
      fontWeight: "bold",
      fontSize: "0.75rem",
    },
  };

  return (
    <div style={styles.container}>
      <style>{`
        @media (min-width: 992px) { .dashboard-grid { grid-template-columns: 1fr 1fr !important; } }
        .scan-line { position: absolute; width: 100%; height: 4px; background: #3b82f6; box-shadow: 0 0 15px #3b82f6; top: 0; animation: scan 2s linear infinite; z-index: 5; }
        .analyzing-text { position: absolute; z-index: 6; background: rgba(0,0,0,0.7); padding: 10px; border-radius: 5px; color: #3b82f6; font-weight: bold; }
        @keyframes scan { 0% { top: 0%; } 100% { top: 100%; } }
        .pulse-sim { animation: pulse-red 2s infinite; border: 2px solid white !important; }
        @keyframes pulse-red { 0% { box-shadow: 0 0 0 0px rgba(239, 68, 68, 0.7); } 70% { box-shadow: 0 0 0 15px rgba(239, 68, 68, 0); } 100% { box-shadow: 0 0 0 0px rgba(239, 68, 68, 0); } }
      `}</style>

      {appError && <div style={styles.errorToast}>⚠️ {appError}</div>}

      {telemetry?.isSandstorm && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100%",
            backgroundColor: "#ef4444",
            padding: "10px",
            zIndex: 3500,
            textAlign: "center",
            fontWeight: "bold",
          }}
        >
          🚨 SANDSTORM ALERT: PANELS STOWED (MODE ACTIVE)
        </div>
      )}

      {/* FULL SCREEN MODAL */}
      <div style={styles.modal}>
        <div
          style={{
            padding: "20px",
            display: "flex",
            justifyContent: "space-between",
            background: "#1e293b",
          }}
        >
          <button
            onClick={() => {
              setModalOpen(false);
              setZoomLevel(1);
            }}
            style={styles.btn}
          >
            ✕ Close
          </button>
          <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
            <button
              onClick={() => setZoomLevel((z) => Math.max(0.5, z - 0.2))}
              style={styles.btn}
            >
              🔍-
            </button>
            <span>{(zoomLevel * 100).toFixed(0)}%</span>
            <button
              onClick={() => setZoomLevel((z) => z + 0.2)}
              style={styles.btn}
            >
              🔍+
            </button>
          </div>
        </div>
        <div
          style={{
            flex: 1,
            overflow: "auto",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <img
            src={showHeatmap ? heatmap : image}
            style={{
              transform: `scale(${zoomLevel})`,
              transition: "0.2s",
              maxWidth: "90%",
            }}
            alt="Zoom"
          />
        </div>
      </div>

      <div style={styles.header}>
        <div>
          <h1 style={{ margin: 0 }}>
            ☀️ ShamsAI{" "}
            <span style={{ color: "#3b82f6", fontSize: "0.6em" }}>PRO</span>
          </h1>
          <button
            onClick={() => setIsSimulated(!isSimulated)}
            className={isSimulated ? "pulse-sim" : ""}
            style={{
              ...styles.btn,
              marginTop: "10px",
              background: isSimulated ? "#ef4444" : "#3b82f6",
              fontSize: "0.8rem",
              padding: "5px 12px",
            }}
          >
            {isSimulated ? "🛑 STOP SIMULATION" : "🌪️ SIMULATE SANDSTORM"}
          </button>
        </div>
        <div style={{ textAlign: "right" }}>
          <p style={{ margin: 0 }}>{telemetry?.location || "Loading..."}</p>
          <p style={{ margin: 0, fontWeight: "bold", color: "#facc15" }}>
            {telemetry?.weather?.temperature || "--"}°C
          </p>
        </div>
      </div>

      <div className="dashboard-grid" style={styles.grid}>
        <div style={styles.card}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginBottom: "1rem",
              alignItems: "center",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "1.2rem" }}>
              📷 Inspection Feed
            </h2>
            <div style={{ display: "flex", gap: "10px" }}>
              {image && (
                <button
                  onClick={clearImage}
                  style={{
                    ...styles.btnSmall,
                    background: "transparent",
                    border: "1px solid #475569",
                    color: "#94a3b8",
                  }}
                >
                  ✕ RESET
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                onChange={handleImageUpload}
                style={{ fontSize: "0.7rem" }}
              />
            </div>
          </div>
          <div style={styles.imageContainer}>
            {image ? (
              <>
                <img
                  src={showHeatmap ? heatmap : image}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "contain",
                  }}
                  alt="Solar"
                />
                {loading && (
                  <>
                    <div className="scan-line"></div>
                    <div className="analyzing-text">
                      AI FILTERING SKY/GROUND...
                    </div>
                  </>
                )}
              </>
            ) : (
              <p style={{ color: "#475569" }}>Awaiting Feed...</p>
            )}
            <canvas ref={canvasRef} style={{ display: "none" }}></canvas>
          </div>
          <div style={{ display: "flex", gap: "10px", marginTop: "10px" }}>
            <button
              onClick={() => setModalOpen(true)}
              disabled={!image}
              style={{ ...styles.btn, flex: 1, opacity: image ? 1 : 0.5 }}
            >
              🔍 Full Screen
            </button>
            <button
              onClick={() => setShowHeatmap(!showHeatmap)}
              disabled={!heatmap}
              style={{
                ...styles.btn,
                flex: 1,
                background: showHeatmap ? "#ef4444" : "#334155",
                opacity: heatmap ? 1 : 0.5,
              }}
            >
              {showHeatmap ? "👁️ View Original" : "🔥 AI Heatmap"}
            </button>
          </div>
          <div style={{ textAlign: "center", marginTop: "15px" }}>
            <p
              style={{
                color: analysis.dust > 10 ? "#f87171" : "#4ade80",
                fontWeight: "bold",
              }}
            >
              {analysis.status}
            </p>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div
            style={{
              ...styles.card,
              border: isSimulated ? "2px solid #ef4444" : "1px solid #334155",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "1.2rem" }}>
              📡 Telemetry Dashboard
            </h2>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "10px",
                marginTop: "1rem",
              }}
            >
              <div>
                <p style={{ color: "#94a3b8", fontSize: "0.7rem" }}>
                  GRID STATUS
                </p>
                <p
                  style={{
                    fontWeight: "bold",
                    color: telemetry?.isSandstorm ? "#ef4444" : "white",
                  }}
                >
                  {telemetry?.grid_status || "--"}
                </p>
              </div>
              <div>
                <p style={{ color: "#94a3b8", fontSize: "0.7rem" }}>SOILING</p>
                <p style={{ fontWeight: "bold" }}>{analysis.dust}%</p>
              </div>
            </div>
            <div
              style={{
                marginTop: "1rem",
                background: "#0f172a",
                padding: "10px",
                borderRadius: "8px",
              }}
            >
              <p style={{ fontSize: "0.7rem" }}>EFFICIENCY FORECAST</p>
              <div
                style={{
                  height: "8px",
                  background: "#334155",
                  borderRadius: "4px",
                  marginTop: "5px",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: telemetry?.isSandstorm
                      ? "0%"
                      : `${100 - analysis.dust}%`,
                    background: "#3b82f6",
                    borderRadius: "4px",
                    transition: "1s",
                  }}
                ></div>
              </div>
            </div>
          </div>

          <div style={{ ...styles.card, flex: 1 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <h2 style={{ margin: 0, fontSize: "1.1rem" }}>📋 History</h2>
              <div style={{ display: "flex", gap: "5px" }}>
                <button
                  onClick={() => downloadCSV(history, "Inspections")}
                  style={{ ...styles.btnSmall, background: "#10b981" }}
                >
                  CSV
                </button>
                <button
                  onClick={() => clearData("inspections")}
                  style={{ ...styles.btnSmall, background: "#64748b" }}
                >
                  CLEAR
                </button>
              </div>
            </div>
            <div style={styles.tableWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Img</th>
                    <th style={styles.th}>Time</th>
                    <th style={styles.th}>Level</th>
                    <th style={styles.th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((log) => (
                    <tr key={log._id}>
                      <td style={styles.td}>
                        <img
                          src={getThumb(log.imagePath)}
                          alt="thumb"
                          style={{
                            width: "35px",
                            height: "25px",
                            borderRadius: "4px",
                            objectFit: "cover",
                            border: "1px solid #475569",
                          }}
                          onClick={() => setImage(log.imagePath)}
                        />
                      </td>
                      <td style={styles.td}>
                        {new Date(log.timestamp).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td style={styles.td}>{log.dustLevel}%</td>
                      <td
                        style={{
                          ...styles.td,
                          color: log.dustLevel > 10 ? "#f87171" : "#4ade80",
                        }}
                      >
                        {log.status.split(" ")[0]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ ...styles.card, flex: 1 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <h2 style={{ margin: 0, fontSize: "1.1rem", color: "#f87171" }}>
                🚨 Alerts
              </h2>
              <div style={{ display: "flex", gap: "5px" }}>
                <button
                  onClick={() => downloadCSV(alerts, "Alerts")}
                  style={{ ...styles.btnSmall, background: "#10b981" }}
                >
                  CSV
                </button>
                <button
                  onClick={() => clearData("alerts")}
                  style={{ ...styles.btnSmall, background: "#ef4444" }}
                >
                  CLEAR
                </button>
              </div>
            </div>
            <div style={styles.tableWrapper}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Time</th>
                    <th style={styles.th}>Event</th>
                    <th style={styles.th}>Wind</th>
                  </tr>
                </thead>
                <tbody>
                  {alerts.length > 0 ? (
                    alerts.map((alert) => (
                      <tr key={alert._id}>
                        <td style={styles.td}>
                          {new Date(alert.timestamp).toLocaleTimeString()}
                        </td>
                        <td style={styles.td}>SANDSTORM</td>
                        <td style={styles.td}>{alert.windSpeed} km/h</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan="3"
                        style={{
                          ...styles.td,
                          textAlign: "center",
                          color: "#475569",
                        }}
                      >
                        No active alerts
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <footer style={styles.footer}>
        <div>
          Developed by{" "}
          <span style={{ color: "#3b82f6", fontWeight: "bold" }}>Anees</span>
        </div>
        <div style={styles.visionBadge}>
          🇸🇦 SAUDI VISION 2030 | RENEWABLE ENERGY
        </div>
        <div style={{ fontSize: "0.7rem", opacity: 0.6 }}>
          © {new Date().getFullYear()} ShamsAI Monitoring
        </div>
      </footer>
    </div>
  );
};

export default App;
