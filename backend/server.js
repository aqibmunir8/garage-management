import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import cookieParser from "cookie-parser";

// Database & Redis Clients
import pool from "./db.js";
import redisClient, { getCacheStats } from "./redis.js";

// Middlewares
import idempotencyMiddleware from "./middleware/idempotency.js";
import errorHandler from "./middleware/errorHandler.js";
import { authenticateToken, requireRole } from "./middleware/auth.js";

// Modular Express Routers
import authRoutes from "./routes/auth.routes.js";
import inventoryRoutes from "./routes/inventory.routes.js";
import workOrdersRoutes, { handleIntake, handleGetWorkOrdersList, handleGetSingleWorkOrder } from "./routes/workOrders.routes.js";
import staffRoutes from "./routes/staff.routes.js";
import ownersRoutes from "./routes/owners.routes.js";
import vehiclesRoutes from "./routes/vehicles.routes.js";
import schedulesRoutes from "./routes/schedules.routes.js";
import auditRoutes from "./routes/audit.routes.js";
import usersRoutes, { handleCreateUser } from "./routes/users.routes.js";
import invoicesRoutes from "./routes/invoices.routes.js";
import exportRoutes from "./routes/export.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import settingsRoutes from "./routes/settings.routes.js";
import baysRoutes from "./routes/bays.routes.js";
import appointmentsRoutes from "./routes/appointments.routes.js";
import { migrateSettingsAndTax } from "./migrate_settings.js";
import { runAppointmentMigration } from "./migrate_appointments.js";
import { runVehicleTypeMigration } from "./migrate_vehicle_type.js";
import { runInventoryBatchesMigration } from "./migrate_inventory_batches.js";
import { startScheduleCleanupJob } from "./services/scheduleCleanup.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, ".env") });

const app = express();
const port = process.env.PORT || 5000;
app.set("trust proxy", 1);

// ==========================================
// 🛡️ SECURE CORS CONFIGURATION
// ==========================================
const normalizeOrigin = (url) => String(url || "").trim().replace(/\/+$/, "");

const envOrigins = [process.env.FRONTEND_URL, process.env.ALLOWED_ORIGINS]
    .filter(Boolean)
    .flatMap((val) => String(val).split(","))
    .map(normalizeOrigin)
    .filter(Boolean);

const allowedOrigins = new Set([
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5000",
    "http://127.0.0.1:5000",
    "https://garage-management-hy5h.onrender.com",
    ...envOrigins,
]);

const isOriginAllowed = (origin) => {
    if (!origin) return true;
    const clean = normalizeOrigin(origin);
    if (allowedOrigins.has(clean)) return true;
    if (process.env.NODE_ENV !== "production") return true;
    // Allow local dev servers on any port and project Vercel deployments (production + previews)
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return true;
    if (/^https:\/\/[a-z0-9-]*(garage|precision)[a-z0-9-]*\.vercel\.app$/i.test(clean)) return true;
    return false;
};

app.use(
    cors({
        origin: (origin, callback) => {
            if (isOriginAllowed(origin)) {
                return callback(null, true);
            }
            console.warn(`[CORS] Blocked disallowed origin: ${origin}`);
            return callback(null, false);
        },
        credentials: true,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: [
            "Content-Type",
            "Authorization",
            "X-Idempotency-Key",
        ],
    })
);

app.use(cookieParser());
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Mutex / Idempotency protection for state mutations
app.use(idempotencyMiddleware);

// Middleware: Sanitize internal database error details in production responses (CWE-209 / SEC-11)
app.use((req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = (body) => {
        if (process.env.NODE_ENV === "production" && body && typeof body === "object") {
            if (res.statusCode >= 500 && body.details) {
                delete body.details;
            }
        }
        return originalJson(body);
    };
    next();
});

// ==========================================
// 1. HEALTH CHECK & TELEMETRY
// ==========================================
app.get("/api/health", async (req, res) => {
    let dbStatus = "Disconnected";
    let serverTime = null;
    let redisStatus = redisClient.isReady ? "Connected (In-Memory Cache)" : "Disconnected";

    try {
        const result = await pool.query("SELECT NOW() as server_time");
        dbStatus = "Connected";
        serverTime = result.rows[0].server_time;
    } catch (err) {
        dbStatus = `Error: ${err.message}`;
    }

    res.json({
        status: dbStatus === "Connected" ? "OK" : "Degraded",
        service: "Precision Garage API",
        database: dbStatus,
        redis: redisStatus,
        cacheTelemetry: getCacheStats(),
        serverTime,
    });
});

// ==========================================
// 2. MODULAR ROUTE MOUNTING
// ==========================================
app.use("/api/auth", authRoutes);
app.use("/api/inventory", inventoryRoutes);

// Work Orders & Intake Endpoints
app.post("/api/intake", authenticateToken, requireRole(["admin", "staff"]), handleIntake);
app.use("/api/work-orders", workOrdersRoutes);
app.use("/api/staff/work-orders", workOrdersRoutes);

// Staff, Owners, Vehicles & Fleet
app.use("/api/staff", staffRoutes);
app.use("/api/owners", ownersRoutes);
app.use("/api/vehicles", vehiclesRoutes);
app.use("/api/owner", vehiclesRoutes); // Supports /api/owner/vehicles

// Schedules, Audit, Invoices & Reports
app.use("/api/schedules", schedulesRoutes);
app.use("/api/bays", baysRoutes);
app.use("/api/appointments", appointmentsRoutes);
app.use("/api/audit-logs", auditRoutes);
app.use("/api/invoices", invoicesRoutes);
app.use("/api/export", exportRoutes);
app.use("/api/ai", aiRoutes);

// Workshop Settings (Tax % and Currency Configuration)
app.use("/api/settings", settingsRoutes);

// User Management & Admin Provisioning
app.post("/api/admin/create-user", handleCreateUser);
app.use("/api/users", usersRoutes);
app.use("/api/admin/users", usersRoutes);

// ==========================================
// 3. GLOBAL ERROR HANDLER & LISTENER
// ==========================================
app.use(errorHandler);

app.listen(port, "0.0.0.0", () => {
    console.log(`🚀 Precision Garage API Server running on port ${port}`);
    migrateSettingsAndTax().catch((err) => {
        console.warn("⚠️ Automatic settings migration notice:", err.message);
    });
    runAppointmentMigration()
        .then(() => {
            startScheduleCleanupJob();
        })
        .catch((err) => {
            console.warn("⚠️ Automatic appointment migration notice:", err.message);
            startScheduleCleanupJob();
        });
    runVehicleTypeMigration().catch((err) => {
        console.warn("⚠️ Automatic vehicle type migration notice:", err.message);
    });
    runInventoryBatchesMigration().catch((err) => {
        console.warn("⚠️ Automatic inventory batches migration notice:", err.message);
    });
});
