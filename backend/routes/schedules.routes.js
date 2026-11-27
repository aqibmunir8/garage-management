import express from "express";
import pool from "../db.js";
import { getCache, setCache, deleteCachePattern } from "../redis.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";
import { cleanupExpiredScheduledTasks } from "../services/scheduleCleanup.js";

const router = express.Router();

// Enforce authentication & staff/admin permissions for workshop schedules
router.use(authenticateToken);
router.use(requireRole(["admin", "staff"]));

// GET /api/schedules - Fetch all scheduled repair and maintenance tasks
router.get("/", async (req, res) => {
    try {
        await cleanupExpiredScheduledTasks();
    } catch (cleanupErr) {
        console.warn("Notice: pre-fetch schedule cleanup skipped:", cleanupErr.message);
    }

    const { date, week_start, include_cancelled } = req.query;
    const cacheKey = `garage:cache:schedules:${date || "all"}:${week_start || "current"}:${include_cancelled || "active"}`;

    try {
        const cached = await getCache(cacheKey);
        if (cached) {
            return res.json({ success: true, source: "redis", data: cached });
        }

        const statusFilter = include_cancelled === "true"
            ? ""
            : "WHERE (t.status IS NULL OR t.status NOT IN ('cancelled'))";

        const query = `
            SELECT 
                t.task_id,
                t.task_title,
                t.task_description,
                t.priority,
                t.status,
                t.bay_assigned,
                TO_CHAR(t.scheduled_date, 'YYYY-MM-DD') AS scheduled_date,
                TO_CHAR(t.start_time, 'HH24:MI') AS start_time,
                TO_CHAR(t.end_time, 'HH24:MI') AS end_time,
                t.duration_hours,
                t.work_order_id,
                t.vehicle_id,
                t.assigned_staff_id,
                t.created_at,
                s.full_name AS assigned_staff_name,
                s.role AS staff_role,
                v.make,
                v.model,
                v.year,
                v.license_plate,
                v.vin,
                v.vehicle_type,
                o.full_name AS owner_name,
                o.phone_number AS owner_phone
            FROM scheduled_tasks t
            LEFT JOIN staff_data s ON t.assigned_staff_id = s.staff_id
            LEFT JOIN vehicles v ON t.vehicle_id = v.vehicle_id
            LEFT JOIN car_owners o ON v.owner_id = o.owner_id
            ${statusFilter}
            ORDER BY t.scheduled_date ASC, t.start_time ASC;
        `;
        const result = await pool.query(query);

        await setCache(cacheKey, result.rows, 120);

        res.json({ success: true, source: "postgres", data: result.rows });
    } catch (err) {
        if (err.code === "42P01") {
            console.warn("Notice: scheduled_tasks table does not exist yet.");
            return res.json({
                success: true,
                source: "empty_fallback",
                data: [],
                tablePending: true,
                message: "scheduled_tasks table pending creation",
            });
        }
        console.error("Error fetching schedules:", err);
        res.status(500).json({ error: "Failed to fetch schedules", details: err.message });
    }
});

// POST /api/schedules - Create scheduled task with automated conflict detection
router.post("/", async (req, res) => {
    const {
        task_title,
        task_description,
        priority = "standard",
        status = "scheduled",
        bay_assigned = "B1",
        scheduled_date,
        start_time = "09:00",
        end_time = "11:00",
        duration_hours = 2.0,
        work_order_id,
        vehicle_id,
        assigned_staff_id,
        force_override = false,
    } = req.body;

    if (!task_title || !scheduled_date) {
        return res.status(400).json({ error: "task_title and scheduled_date are required." });
    }

    try {
        // Conflict Check: Check for overlapping Bay assignments unless overridden
        if (!force_override && bay_assigned) {
            const bayConflictRes = await pool.query(
                `SELECT task_id, task_title, TO_CHAR(start_time, 'HH24:MI') as start_time, TO_CHAR(end_time, 'HH24:MI') as end_time 
                 FROM scheduled_tasks 
                 WHERE scheduled_date = $1::DATE 
                   AND bay_assigned = $2 
                   AND status NOT IN ('cancelled', 'completed')
                   AND (start_time < $4::TIME AND end_time > $3::TIME)
                 LIMIT 1;`,
                [scheduled_date, bay_assigned, start_time, end_time]
            );

            if (bayConflictRes.rows.length > 0) {
                const conflict = bayConflictRes.rows[0];
                return res.status(409).json({
                    error: `Workshop Bay conflict: '${bay_assigned}' is already booked for '${conflict.task_title}' from ${conflict.start_time} to ${conflict.end_time}.`,
                    conflictType: "BAY_OCCUPIED",
                    conflictTask: conflict,
                });
            }
        }

        // Conflict Check: Check for technician overlap unless overridden
        if (!force_override && assigned_staff_id) {
            const staffConflictRes = await pool.query(
                `SELECT task_id, task_title, TO_CHAR(start_time, 'HH24:MI') as start_time, TO_CHAR(end_time, 'HH24:MI') as end_time 
                 FROM scheduled_tasks 
                 WHERE scheduled_date = $1::DATE 
                   AND assigned_staff_id = $2 
                   AND status NOT IN ('cancelled', 'completed')
                   AND (start_time < $4::TIME AND end_time > $3::TIME)
                 LIMIT 1;`,
                [scheduled_date, parseInt(assigned_staff_id, 10), start_time, end_time]
            );

            if (staffConflictRes.rows.length > 0) {
                const conflict = staffConflictRes.rows[0];
                return res.status(409).json({
                    error: `Technician schedule overlap: This staff member is already assigned to '${conflict.task_title}' from ${conflict.start_time} to ${conflict.end_time}.`,
                    conflictType: "STAFF_BUSY",
                    conflictTask: conflict,
                });
            }
        }

        const query = `
            INSERT INTO scheduled_tasks (
                task_title,
                task_description,
                priority,
                status,
                bay_assigned,
                scheduled_date,
                start_time,
                end_time,
                duration_hours,
                work_order_id,
                vehicle_id,
                assigned_staff_id
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7::TIME, $8::TIME, $9, $10, $11, $12)
            RETURNING *;
        `;
        const result = await pool.query(query, [
            task_title.trim(),
            task_description ? task_description.trim() : null,
            priority,
            status,
            bay_assigned,
            scheduled_date,
            start_time,
            end_time,
            parseFloat(duration_hours) || 2.0,
            work_order_id || null,
            vehicle_id || null,
            assigned_staff_id ? parseInt(assigned_staff_id, 10) : null,
        ]);

        await deleteCachePattern("garage:cache:schedules:*");
        await deleteCachePattern("garage:cache:workorder:details:*");
        await deleteCachePattern("garage:cache:vehicle:*");

        res.status(201).json({
            success: true,
            message: "Scheduled task created successfully",
            data: result.rows[0],
        });
    } catch (err) {
        if (err.code === "42P01") {
            return res.status(400).json({
                error: "The scheduled_tasks table has not been created yet in PostgreSQL. Please execute the provided SQL query first.",
                tablePending: true,
            });
        }
        console.error("Error creating scheduled task:", err);
        res.status(500).json({ error: "Failed to create scheduled task", details: err.message });
    }
});

// POST /api/schedules/cleanup-expired - Manually purge expired unreceived tasks (>24h)
router.post("/cleanup-expired", requireRole(["admin"]), async (req, res) => {
    try {
        const graceHours = req.body?.grace_hours ? parseInt(req.body.grace_hours, 10) : 24;
        const result = await cleanupExpiredScheduledTasks({
            force: true,
            graceHours: isNaN(graceHours) || graceHours < 1 ? 24 : graceHours,
        });
        res.json({
            success: true,
            message: `Cleanup completed: removed ${result.deletedTasksCount} expired task(s) and ${result.deletedAppointmentsCount} unreceived appointment(s).`,
            ...result,
        });
    } catch (err) {
        console.error("Error running manual schedule cleanup:", err);
        res.status(500).json({ error: "Failed to clean up expired scheduled tasks", details: err.message });
    }
});

// PATCH / PUT /api/schedules/:id - Update scheduled task
const handleUpdateScheduleTask = async (req, res) => {
    const { id } = req.params;
    const {
        task_title,
        task_description,
        priority,
        status,
        bay_assigned,
        scheduled_date,
        start_time,
        end_time,
        duration_hours,
        assigned_staff_id,
    } = req.body;

    try {
        const query = `
            UPDATE scheduled_tasks
            SET
                task_title = COALESCE($1, task_title),
                task_description = COALESCE($2, task_description),
                priority = COALESCE($3, priority),
                status = COALESCE($4, status),
                bay_assigned = COALESCE($5, bay_assigned),
                scheduled_date = COALESCE($6, scheduled_date),
                start_time = COALESCE($7::TIME, start_time),
                end_time = COALESCE($8::TIME, end_time),
                duration_hours = COALESCE($9, duration_hours),
                assigned_staff_id = COALESCE($10, assigned_staff_id),
                updated_at = CURRENT_TIMESTAMP
            WHERE task_id = $11
            RETURNING *;
        `;
        const result = await pool.query(query, [
            task_title ? task_title.trim() : null,
            task_description !== undefined ? task_description : null,
            priority || null,
            status || null,
            bay_assigned || null,
            scheduled_date || null,
            start_time || null,
            end_time || null,
            duration_hours ? parseFloat(duration_hours) : null,
            assigned_staff_id ? parseInt(assigned_staff_id, 10) : null,
            id,
        ]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: "Scheduled task not found" });
        }
        const task = result.rows[0];

        if (task.work_order_id) {
            const schedStart = task.scheduled_date && task.start_time ? `${task.scheduled_date}T${task.start_time}:00` : null;
            const schedEnd = task.scheduled_date && task.end_time ? `${task.scheduled_date}T${task.end_time}:00` : null;

            await pool.query(
                `UPDATE work_order_data
                 SET bay_assigned = COALESCE($1, bay_assigned),
                     scheduled_start = COALESCE($2::TIMESTAMP, scheduled_start),
                     scheduled_end = COALESCE($3::TIMESTAMP, scheduled_end),
                     assigned_staff_id = COALESCE($4, assigned_staff_id),
                     updated_at = CURRENT_TIMESTAMP
                 WHERE work_order_id = $5;`,
                [task.bay_assigned, schedStart, schedEnd, task.assigned_staff_id, task.work_order_id]
            );

            await pool.query(
                `UPDATE appointments
                 SET bay_id = COALESCE($1, bay_id),
                     appointment_date = COALESCE($2::DATE, appointment_date),
                     start_time = COALESCE($3::TIME, start_time),
                     end_time = COALESCE($4::TIME, end_time),
                     updated_at = CURRENT_TIMESTAMP
                 WHERE work_order_id = $5;`,
                [task.bay_assigned, task.scheduled_date, task.start_time, task.end_time, task.work_order_id]
            );
        }

        await deleteCachePattern("garage:cache:appointments:*");
        await deleteCachePattern("garage:cache:schedules:*");
        await deleteCachePattern("garage:cache:workorder:*");
        await deleteCachePattern("garage:cache:vehicle:*");
        await deleteCachePattern("garage:cache:vehicles:*");
        await deleteCachePattern("garage:cache:owner:*");
        await deleteCachePattern("garage:cache:bays:*");

        res.json({ success: true, message: "Task updated successfully", data: task });
    } catch (err) {
        console.error("Error updating scheduled task:", err);
        res.status(500).json({ error: "Failed to update scheduled task", details: err.message });
    }
};

router.patch("/:id", handleUpdateScheduleTask);
router.put("/:id", handleUpdateScheduleTask);

// DELETE /api/schedules/:id - Delete scheduled task (Admin only)
router.delete("/:id", requireRole(["admin"]), async (req, res) => {
    const { id } = req.params;

    try {
        const result = await pool.query("DELETE FROM scheduled_tasks WHERE task_id = $1 RETURNING *;", [id]);
        if (result.rows.length === 0) {
            return res.status(404).json({ error: "Scheduled task not found" });
        }
        const task = result.rows[0];

        if (task.work_order_id) {
            // Mark linked appointment as cancelled
            await pool.query("UPDATE appointments SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE work_order_id = $1;", [task.work_order_id]);

            // Revert work order if it was scheduled
            await pool.query(
                `UPDATE work_order_data
                 SET status = 'received',
                     bay_assigned = NULL,
                     scheduled_start = NULL,
                     scheduled_end = NULL,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE work_order_id = $1 AND status = 'scheduled';`,
                [task.work_order_id]
            );
        }

        await deleteCachePattern("garage:cache:appointments:*");
        await deleteCachePattern("garage:cache:schedules:*");
        await deleteCachePattern("garage:cache:workorder:*");
        await deleteCachePattern("garage:cache:vehicle:*");
        await deleteCachePattern("garage:cache:vehicles:*");
        await deleteCachePattern("garage:cache:owner:*");
        await deleteCachePattern("garage:cache:bays:*");

        res.json({ success: true, message: "Scheduled task deleted and bay slot freed", data: task });
    } catch (err) {
        console.error("Error deleting scheduled task:", err);
        res.status(500).json({ error: "Failed to delete scheduled task", details: err.message });
    }
});

export default router;
