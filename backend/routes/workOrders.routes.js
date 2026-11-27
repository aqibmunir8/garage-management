import express from "express";
import pool from "../db.js";
import { getCache, setCache, deleteCache, deleteCachePattern } from "../redis.js";
import { authenticateToken, requireRole } from "../middleware/auth.js";
import { cleanupExpiredScheduledTasks } from "../services/scheduleCleanup.js";

const router = express.Router();

// ==========================================
// VEHICLE INTAKE & WORK ORDER GENERATION
// ==========================================
export const handleIntake = async (req, res) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const {
            vin,
            make,
            model,
            year,
            licensePlate,
            fullName,
            phone,
            email,
            selectedOwnerId,
            notes,
            vatNumber,
            vat_number,
            vehicleType,
            vehicle_type,
            carType,
        } = req.body;
        const cleanVat = (vatNumber || vat_number || "").trim();
        const cleanVehicleType = (vehicleType || vehicle_type || carType || "Sedan").trim();

        if (!vin || !make || !model || !year || !licensePlate) {
            await client.query("ROLLBACK");
            return res.status(400).json({
                error: "All vehicle details (VIN, Make, Model, Year, License Plate) are required.",
            });
        }

        const sanitizedVin = vin.trim().toUpperCase();
        const parsedYear = parseInt(year, 10);
        if (isNaN(parsedYear) || parsedYear < 1900 || parsedYear > 2100) {
            await client.query("ROLLBACK");
            return res.status(400).json({
                error: "Invalid vehicle year. Must be between 1900 and 2100.",
            });
        }

        // STEP 1: RESOLVE CAR OWNER
        let ownerId = selectedOwnerId || null;

        if (ownerId) {
            const checkOwner = await client.query(
                "SELECT owner_id, full_name, phone_number, email_address FROM car_owners WHERE owner_id = $1;",
                [ownerId]
            );
            if (checkOwner.rows.length === 0) {
                ownerId = null;
            } else if (cleanVat) {
                await client.query("UPDATE car_owners SET vat_number = COALESCE(vat_number, $1) WHERE owner_id = $2;", [cleanVat, ownerId]);
            }
        }

        if (!ownerId) {
            const cleanPhone = (phone || "").trim();
            const cleanEmail = (email || "").trim().toLowerCase();
            const cleanName = (fullName || "").trim();

            if (!cleanName || !cleanPhone) {
                await client.query("ROLLBACK");
                return res.status(400).json({
                    error: "Owner Full Name and Phone Number are required.",
                });
            }

            const findOwnerQuery = `
                SELECT owner_id, full_name, phone_number, email_address 
                FROM car_owners 
                WHERE phone_number = $1 OR (email_address IS NOT NULL AND LOWER(email_address) = $2)
                LIMIT 1;
            `;
            const existingOwner = await client.query(findOwnerQuery, [cleanPhone, cleanEmail || null]);

            if (existingOwner.rows.length > 0) {
                ownerId = existingOwner.rows[0].owner_id;
                if (cleanVat) {
                    await client.query("UPDATE car_owners SET vat_number = COALESCE(vat_number, $1) WHERE owner_id = $2;", [cleanVat, ownerId]);
                }
            } else {
                const insertOwnerQuery = `
                    INSERT INTO car_owners (
                        full_name,
                        phone_number,
                        email_address,
                        billing_address,
                        is_vip,
                        vat_number
                    )
                    VALUES ($1, $2, $3, NULL, FALSE, $4)
                    RETURNING owner_id, full_name, phone_number, email_address, vat_number;
                `;
                const newOwnerResult = await client.query(insertOwnerQuery, [
                    cleanName,
                    cleanPhone,
                    cleanEmail || null,
                    cleanVat || null,
                ]);
                ownerId = newOwnerResult.rows[0].owner_id;
            }
        }

        // STEP 2: RESOLVE VEHICLE
        let vehicleId = null;
        const checkVehicle = await client.query(
            "SELECT vehicle_id, owner_id, vin, make, model, year, license_plate, vehicle_type FROM vehicles WHERE UPPER(vin) = $1;",
            [sanitizedVin]
        );

        if (checkVehicle.rows.length > 0) {
            vehicleId = checkVehicle.rows[0].vehicle_id;
            await client.query(
                `UPDATE vehicles 
                 SET owner_id = $1, make = $2, model = $3, year = $4, license_plate = $5, vehicle_type = COALESCE($6, vehicle_type, 'Sedan') 
                 WHERE vehicle_id = $7;`,
                [ownerId, make.trim(), model.trim(), parsedYear, licensePlate.trim().toUpperCase(), cleanVehicleType, vehicleId]
            );
        } else {
            const insertVehicleQuery = `
                INSERT INTO vehicles (
                    owner_id,
                    vin,
                    make,
                    model,
                    year,
                    license_plate,
                    vehicle_type
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7)
                RETURNING vehicle_id, owner_id, vin, make, model, year, license_plate, vehicle_type;
            `;
            const newVehicleResult = await client.query(insertVehicleQuery, [
                ownerId,
                sanitizedVin,
                make.trim(),
                model.trim(),
                parsedYear,
                licensePlate.trim().toUpperCase(),
                cleanVehicleType,
            ]);
            vehicleId = newVehicleResult.rows[0].vehicle_id;
        }

        // STEP 3: CREATE WORK ORDER
        const insertWorkOrderQuery = `
            INSERT INTO work_order_data (
                vehicle_id,
                assigned_staff_id,
                service_advisor_id,
                status,
                bay_assigned,
                initial_observations,
                estimated_cost,
                total_cost
            )
            VALUES ($1, NULL, NULL, 'received', 'B1', $2, 0.00, 0.00)
            RETURNING *;
        `;
        const workOrderResult = await client.query(insertWorkOrderQuery, [
            vehicleId,
            notes ? notes.trim() : "Initial vehicle drop-off inspection pending",
        ]);

        const createdWorkOrder = workOrderResult.rows[0];

        // STEP 4: RECORD IN AUDIT LOG
        const auditLogQuery = `
            INSERT INTO audit_logs (
                work_order_id,
                staff_id,
                event_type,
                description,
                payload_json
            )
            VALUES ($1, NULL, 'WORK_ORDER_CREATED', $2, $3);
        `;
        await client.query(auditLogQuery, [
            createdWorkOrder.work_order_id,
            `Work order ${createdWorkOrder.work_order_id} opened for ${make} ${model} (${licensePlate})`,
            JSON.stringify({
                vin: sanitizedVin,
                owner_id: ownerId,
                vehicle_id: vehicleId,
                initial_status: "received",
            }),
        ]);

        await client.query("COMMIT");

        // Prepare Complete Response Payload
        const responseData = {
            work_order_id: createdWorkOrder.work_order_id,
            status: createdWorkOrder.status,
            bay_assigned: createdWorkOrder.bay_assigned,
            created_at: createdWorkOrder.created_at,
            initial_observations: createdWorkOrder.initial_observations,
            estimated_cost: createdWorkOrder.estimated_cost,
            total_cost: createdWorkOrder.total_cost,
            vehicle: {
                vehicle_id: vehicleId,
                vin: sanitizedVin,
                make: make.trim(),
                model: model.trim(),
                year: parsedYear,
                license_plate: licensePlate.trim().toUpperCase(),
            },
            owner: {
                owner_id: ownerId,
                full_name: fullName ? fullName.trim() : "",
                phone_number: phone ? phone.trim() : "",
                email_address: email ? email.trim() : "",
            },
        };

        // Cache Invalidation
        await deleteCachePattern("garage:cache:owners:*");
        await deleteCachePattern("garage:cache:users:*");
        await deleteCachePattern("garage:cache:workorders:*");
        await deleteCachePattern("garage:cache:owner:vehicles:*");
        await deleteCachePattern("garage:cache:vehicle:*");
        await deleteCachePattern("garage:cache:dashboard:*");
        await deleteCachePattern("garage:cache:staff:*");
        await setCache(`garage:cache:vehicle:vin:${sanitizedVin}`, responseData, 3600);
        await setCache(`garage:cache:workorder:${createdWorkOrder.work_order_id}`, responseData, 3600);

        return res.status(201).json({
            success: true,
            message: `Vehicle intake processed successfully. Work Order '${createdWorkOrder.work_order_id}' generated.`,
            data: responseData,
        });
    } catch (err) {
        await client.query("ROLLBACK");
        console.error("Error during vehicle intake transaction:", err);
        return res.status(500).json({
            error: "Failed to process vehicle intake and create work order in database.",
            details: err.message,
        });
    } finally {
        client.release();
    }
};

// ==========================================
// WORK ORDERS LIST & METRICS
// ==========================================
export const handleGetWorkOrdersList = async (req, res) => {
    try {
        await cleanupExpiredScheduledTasks();
    } catch (cleanupErr) {
        console.warn("Notice: pre-fetch work orders cleanup skipped:", cleanupErr.message);
    }

    const isOwner = req.user?.role === "car_owner" || req.user?.role === "owner";
    const ownerScopeId = isOwner ? req.user?.owner_id : null;
    const cacheKey = `garage:cache:workorders:list:${ownerScopeId || "all"}`;

    try {
        const cached = await getCache(cacheKey);
        if (cached) {
            return res.json({ success: true, source: "redis", data: cached });
        }

        let whereClause = "1=1";
        const queryParams = [];
        if (ownerScopeId) {
            queryParams.push(ownerScopeId);
            whereClause = `o.owner_id = $${queryParams.length}`;
        }

        const query = `
            SELECT 
                w.work_order_id,
                w.vehicle_id,
                w.assigned_staff_id,
                w.service_advisor_id,
                w.status,
                w.bay_assigned,
                w.scheduled_start,
                w.scheduled_end,
                w.initial_observations,
                w.estimated_cost,
                w.total_cost,
                w.booked_by,
                w.created_at,
                w.updated_at,
                v.vin,
                v.make,
                v.model,
                v.year,
                v.license_plate,
                v.vehicle_type,
                o.owner_id,
                o.full_name AS owner_name,
                o.phone_number AS owner_phone,
                o.email_address AS owner_email,
                o.is_vip AS owner_is_vip,
                s.full_name AS assigned_staff_name,
                s.role AS assigned_staff_role,
                sa.full_name AS service_advisor_name,
                (SELECT COUNT(*) FROM work_order_items wi WHERE wi.work_order_id = w.work_order_id) AS items_count,
                (SELECT COUNT(*) FROM work_order_media wm WHERE wm.work_order_id = w.work_order_id) AS media_count
            FROM work_order_data w
            JOIN vehicles v ON w.vehicle_id = v.vehicle_id
            JOIN car_owners o ON v.owner_id = o.owner_id
            LEFT JOIN staff_data s ON w.assigned_staff_id = s.staff_id
            LEFT JOIN staff_data sa ON w.service_advisor_id = sa.staff_id
            WHERE ${whereClause}
            ORDER BY 
                CASE 
                    WHEN w.status = 'in_progress' THEN 1
                    WHEN w.status = 'scheduled' THEN 2
                    WHEN w.status = 'received' THEN 3
                    WHEN w.status = 'diagnosed' THEN 4
                    WHEN w.status = 'ready' THEN 5
                    WHEN w.status = 'completed' THEN 6
                    ELSE 7 
                END,
                w.created_at DESC;
        `;
        const result = await pool.query(query, queryParams);

        await setCache(cacheKey, result.rows, 300);

        res.json({ success: true, source: "postgres", data: result.rows });
    } catch (err) {
        console.error("Error fetching work orders list:", err);
        res.status(500).json({ error: "Failed to fetch work orders", details: err.message });
    }
};

// ==========================================
// SINGLE WORK ORDER DETAILS
// ==========================================
export const handleGetSingleWorkOrder = async (req, res) => {
    const rawId = req.params.id;
    const cleanId = (rawId || "").trim();
    const rawRole = (req.user?.role || "").toLowerCase();
    const isOwner = rawRole === "car_owner" || rawRole === "owner";
    const cacheKey = `garage:cache:workorder:details:${cleanId.toUpperCase()}`;

    try {
        const cached = await getCache(cacheKey);
        if (cached) {
            if (isOwner) {
                if (!req.user?.owner_id || cached.owner_id !== req.user.owner_id) {
                    return res.status(403).json({
                        error: "Access denied. You do not have permission to view this work order.",
                        code: "FORBIDDEN_WORK_ORDER",
                    });
                }
                const sanitizedCached = {
                    ...cached,
                    timeline: Array.isArray(cached.timeline)
                        ? cached.timeline.filter((t) => !t.payload_json || t.payload_json.type !== "INTERNAL_NOTE")
                        : [],
                };
                return res.json({ success: true, source: "redis", data: sanitizedCached });
            }
            return res.json({ success: true, source: "redis", data: cached });
        }

        const mainQuery = `
            SELECT 
                w.*,
                v.vin, v.make, v.model, v.year, v.license_plate, v.vehicle_type,
                o.owner_id, o.full_name AS owner_name, o.phone_number AS owner_phone, o.email_address AS owner_email, o.is_vip AS owner_is_vip,
                s.full_name AS assigned_staff_name, s.role AS assigned_staff_role, s.hourly_rate AS staff_hourly_rate,
                sa.full_name AS service_advisor_name
            FROM work_order_data w
            JOIN vehicles v ON w.vehicle_id = v.vehicle_id
            JOIN car_owners o ON v.owner_id = o.owner_id
            LEFT JOIN staff_data s ON w.assigned_staff_id = s.staff_id
            LEFT JOIN staff_data sa ON w.service_advisor_id = sa.staff_id
            WHERE UPPER(TRIM(w.work_order_id)) = UPPER(TRIM($1));
        `;
        const mainResult = await pool.query(mainQuery, [cleanId]);

        if (mainResult.rows.length === 0) {
            return res.status(404).json({ error: "Work order not found" });
        }

        const workOrder = mainResult.rows[0];
        if (isOwner && (!req.user?.owner_id || workOrder.owner_id !== req.user.owner_id)) {
            return res.status(403).json({
                error: "Access denied. You do not have permission to view this work order.",
                code: "FORBIDDEN_WORK_ORDER",
            });
        }
        const canonicalId = workOrder.work_order_id;

        const itemsQuery = `
            SELECT 
                wi.*,
                i.sku,
                i.part_name,
                i.category as part_category,
                i.stock_quantity
            FROM work_order_items wi
            LEFT JOIN inventory_data i ON wi.part_id = i.part_id
            WHERE UPPER(TRIM(wi.work_order_id)) = UPPER(TRIM($1))
            ORDER BY wi.item_id ASC;
        `;
        const itemsResult = await pool.query(itemsQuery, [canonicalId]);

        const mediaQuery = `
            SELECT * FROM work_order_media 
            WHERE UPPER(TRIM(work_order_id)) = UPPER(TRIM($1)) 
            ORDER BY uploaded_at DESC;
        `;
        const mediaResult = await pool.query(mediaQuery, [canonicalId]);

        const timelineQuery = `
            SELECT 
                a.log_id,
                a.event_type,
                a.description,
                a.payload_json,
                a.created_at,
                s.full_name AS staff_name
            FROM audit_logs a
            LEFT JOIN staff_data s ON a.staff_id = s.staff_id
            WHERE UPPER(TRIM(a.work_order_id)) = UPPER(TRIM($1))
            ORDER BY a.created_at DESC;
        `;
        const timelineResult = await pool.query(timelineQuery, [canonicalId]);

        let scheduledTasks = [];
        try {
            const tasksQuery = `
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
                    s.full_name AS assigned_staff_name
                FROM scheduled_tasks t
                LEFT JOIN staff_data s ON t.assigned_staff_id = s.staff_id
                WHERE UPPER(TRIM(t.work_order_id)) = UPPER(TRIM($1)) OR t.vehicle_id = $2
                ORDER BY t.scheduled_date ASC, t.start_time ASC;
            `;
            const tasksResult = await pool.query(tasksQuery, [canonicalId, workOrder.vehicle_id]);
            scheduledTasks = tasksResult.rows;
        } catch (taskErr) {
            scheduledTasks = [];
        }

        let appointment = null;
        try {
            const appRes = await pool.query(
                `SELECT a.appointment_id, a.bay_id, b.bay_name, b.bay_type,
                        TO_CHAR(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
                        TO_CHAR(a.start_time, 'HH24:MI') AS start_time,
                        TO_CHAR(a.end_time, 'HH24:MI') AS end_time,
                        a.status, a.service_type, a.customer_notes, a.booked_by
                 FROM appointments a
                 LEFT JOIN workshop_bays b ON a.bay_id = b.bay_id
                 WHERE a.work_order_id = $1
                 ORDER BY a.appointment_date DESC, a.start_time DESC
                 LIMIT 1;`,
                [canonicalId]
            );
            appointment = appRes.rows[0] || null;
        } catch (appErr) {
            appointment = null;
        }

        const fullData = {
            ...workOrder,
            items: itemsResult.rows,
            media: mediaResult.rows,
            timeline: isOwner
                ? timelineResult.rows.filter((t) => !t.payload_json || t.payload_json.type !== "INTERNAL_NOTE")
                : timelineResult.rows,
            scheduled_tasks: scheduledTasks,
            appointment: appointment,
        };

        await setCache(cacheKey, fullData, 300);

        res.json({ success: true, source: "postgres", data: fullData });
    } catch (err) {
        console.error("Error fetching work order details:", err);
        res.status(500).json({ error: "Failed to fetch work order details", details: err.message });
    }
};

// Protect all router endpoints with authenticateToken
router.use(authenticateToken);

// Routes Registration
router.get("/", handleGetWorkOrdersList);
router.get("/:id", handleGetSingleWorkOrder);

// POST /api/work-orders/:id/notes
router.post("/:id/notes", requireRole(["admin", "staff"]), async (req, res) => {
    const { id } = req.params;
    const { note, staff_id } = req.body;

    if (!note || !note.trim()) {
        return res.status(400).json({ error: "Note text is required." });
    }

    try {
        const query = `
            INSERT INTO audit_logs (work_order_id, staff_id, event_type, description, payload_json)
            VALUES ($1, $2, 'NOTE_ADDED', $3, $4)
            RETURNING *;
        `;
        const result = await pool.query(query, [
            id,
            staff_id ? parseInt(staff_id, 10) : null,
            note.trim(),
            JSON.stringify({ type: "INTERNAL_NOTE" }),
        ]);

        await deleteCache(`garage:cache:workorder:details:${id}`);

        res.status(201).json({ success: true, message: "Note added to activity log", data: result.rows[0] });
    } catch (err) {
        console.error("Error adding note:", err);
        res.status(500).json({ error: "Failed to add note", details: err.message });
    }
});

// DELETE /api/work-orders/:id
router.delete("/:id", requireRole(["admin"]), async (req, res) => {
    const { id } = req.params;

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const checkRes = await client.query(
            "SELECT work_order_id, status, vehicle_id FROM work_order_data WHERE work_order_id = $1 FOR UPDATE;",
            [id]
        );

        if (checkRes.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: `Work order [${id}] not found.` });
        }

        const wo = checkRes.rows[0];
        const allowedPhases = ["received", "diagnosed"];
        if (!allowedPhases.includes(wo.status)) {
            await client.query("ROLLBACK");
            return res.status(400).json({
                error: `Cannot delete work order in '${wo.status}' state. Only orders in 'received' or 'diagnosed' phase can be deleted. Once repair progress begins, work orders are locked.`,
            });
        }

        // Restore any allocated inventory parts to batches & inventory_data
        const allocatedParts = await client.query(
            "SELECT item_id, part_id, quantity_or_hours FROM work_order_items WHERE work_order_id = $1 AND item_type = 'part' AND part_id IS NOT NULL;",
            [id]
        );

        for (const part of allocatedParts.rows) {
            const allocRes = await client.query(
                "SELECT allocation_id, batch_id, quantity FROM work_order_item_allocations WHERE item_id = $1;",
                [part.item_id]
            );
            let restoredViaBatch = false;
            if (allocRes.rows.length > 0) {
                for (const alloc of allocRes.rows) {
                    await client.query(
                        `UPDATE inventory_batches 
                         SET quantity_remaining = quantity_remaining + $1, updated_at = CURRENT_TIMESTAMP 
                         WHERE batch_id = $2;`,
                        [alloc.quantity, alloc.batch_id]
                    );
                }
                restoredViaBatch = true;
            } else {
                // Fallback for legacy records
                const latestBatch = await client.query(
                    "SELECT batch_id FROM inventory_batches WHERE part_id = $1 ORDER BY created_at DESC LIMIT 1;",
                    [part.part_id]
                );
                if (latestBatch.rows.length > 0) {
                    await client.query(
                        "UPDATE inventory_batches SET quantity_remaining = quantity_remaining + $1 WHERE batch_id = $2;",
                        [Math.round(parseFloat(part.quantity_or_hours) || 1), latestBatch.rows[0].batch_id]
                    );
                    restoredViaBatch = true;
                }
            }

            if (!restoredViaBatch) {
                const qty = parseFloat(part.quantity_or_hours) || 0;
                if (qty > 0) {
                    await client.query(
                        "UPDATE inventory_data SET stock_quantity = stock_quantity + $1 WHERE part_id = $2;",
                        [qty, part.part_id]
                    );
                }
            }
        }

        // Delete dependencies
        await client.query("DELETE FROM work_order_items WHERE work_order_id = $1;", [id]);
        await client.query("DELETE FROM work_order_media WHERE work_order_id = $1;", [id]);
        await client.query("DELETE FROM invoice_data WHERE work_order_id = $1;", [id]);
        await client.query("DELETE FROM scheduled_tasks WHERE work_order_id = $1;", [id]);
        await client.query("DELETE FROM appointments WHERE work_order_id = $1;", [id]);
        await client.query("DELETE FROM audit_logs WHERE work_order_id = $1;", [id]);
        await client.query("DELETE FROM work_order_data WHERE work_order_id = $1;", [id]);

        await client.query("COMMIT");

        // Flush caches
        await deleteCache(`garage:cache:workorder:details:${id}`);
        await deleteCachePattern("garage:cache:workorders:*");
        await deleteCachePattern("garage:cache:dashboard:*");
        await deleteCachePattern("garage:cache:inventory:*");
        await deleteCachePattern("garage:cache:schedules:*");
        await deleteCachePattern("garage:cache:appointments:*");
        await deleteCachePattern("garage:cache:bays:*");
        await deleteCachePattern("garage:cache:owner:vehicles:*");
        await deleteCachePattern("garage:cache:vehicle:*");
        await deleteCachePattern("garage:cache:owners:*");
        await deleteCachePattern("garage:cache:staff:*");

        res.json({
            success: true,
            message: `Work Order [${id}] has been completely deleted, and any allocated parts have been returned to inventory.`,
        });
    } catch (err) {
        await client.query("ROLLBACK");
        console.error(`Error deleting work order [${id}]:`, err);
        res.status(500).json({ error: "Failed to delete work order", details: err.message });
    } finally {
        client.release();
    }
});

// Status & Progress Pipeline Transition
router.patch("/:id/status", requireRole(["admin", "staff"]), async (req, res) => {
    const { id } = req.params;
    const { status, staff_id, notes } = req.body;

    const validStatuses = ["received", "scheduled", "diagnosed", "in_progress", "ready", "completed", "cancelled"];
    if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(", ")}` });
    }

    const VALID_TRANSITIONS = {
        received: ["scheduled", "diagnosed", "in_progress", "cancelled"],
        scheduled: ["received", "diagnosed", "in_progress", "cancelled"],
        diagnosed: ["scheduled", "in_progress", "received", "cancelled"],
        in_progress: ["ready", "diagnosed", "cancelled"],
        ready: ["completed", "in_progress", "cancelled"],
        completed: [], // Permanently locked: Once vehicle is picked up (completed), status can never be changed
        cancelled: ["received", "scheduled"],
    };

    try {
        const currentRes = await pool.query(
            "SELECT status FROM work_order_data WHERE work_order_id = $1;",
            [id]
        );

        if (currentRes.rows.length === 0) {
            return res.status(404).json({ error: "Work order not found" });
        }

        const currentStatus = currentRes.rows[0].status;

        // Hard lock: Neither admin nor anyone else can change the status once car is picked up (completed)
        if (currentStatus === "completed") {
            return res.status(403).json({
                error: "This work order has already been marked as 'Completed (Car Picked Up)'. The status is permanently locked and cannot be changed by anyone.",
                code: "WORK_ORDER_COMPLETED_LOCKED",
            });
        }

        if (currentStatus !== status) {
            const allowed = VALID_TRANSITIONS[currentStatus] || [];
            if (!allowed.includes(status)) {
                return res.status(400).json({
                    error: `Invalid transition from '${currentStatus}' to '${status}'. Allowed next stages: ${allowed.join(", ") || "none"}.`,
                });
            }
        }

        const result = await pool.query(
            `UPDATE work_order_data 
             SET status = $1, updated_at = CURRENT_TIMESTAMP 
             WHERE work_order_id = $2 
             RETURNING *;`,
            [status, id]
        );

        // Keep linked scheduled_tasks synchronized with work order progression
        if (["in_progress", "diagnosed"].includes(status)) {
            await pool.query(
                `UPDATE scheduled_tasks
                 SET status = 'in_progress', updated_at = CURRENT_TIMESTAMP
                 WHERE work_order_id = $1 AND status = 'scheduled';`,
                [id]
            );
        } else if (["ready", "completed"].includes(status)) {
            await pool.query(
                `UPDATE scheduled_tasks
                 SET status = 'completed', updated_at = CURRENT_TIMESTAMP
                 WHERE work_order_id = $1 AND status IN ('scheduled', 'in_progress');`,
                [id]
            );
        } else if (status === "cancelled") {
            await pool.query(
                `UPDATE scheduled_tasks
                 SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
                 WHERE work_order_id = $1 AND status IN ('scheduled', 'in_progress');`,
                [id]
            );
        }

        // Audit Log
        await pool.query(
            `INSERT INTO audit_logs (work_order_id, staff_id, event_type, description, payload_json)
             VALUES ($1, $2, 'STATUS_CHANGE', $3, $4);`,
            [
                id,
                staff_id || null,
                `Work Order ${id} transitioned from '${currentStatus.toUpperCase()}' to '${status.toUpperCase()}'`,
                JSON.stringify({ previous_status: currentStatus, new_status: status, notes: notes || null }),
            ]
        );

        await deleteCachePattern("garage:cache:workorders:*");
        await deleteCache(`garage:cache:workorder:details:${id}`);
        await deleteCachePattern("garage:cache:schedules:*");
        await deleteCachePattern("garage:cache:appointments:*");
        await deleteCachePattern("garage:cache:bays:*");
        await deleteCachePattern("garage:cache:owner:vehicles:*");
        await deleteCachePattern("garage:cache:vehicle:*");
        await deleteCachePattern("garage:cache:dashboard:*");
        await deleteCachePattern("garage:cache:staff:*");

        res.json({ success: true, message: `Status updated to ${status}`, data: result.rows[0] });
    } catch (err) {
        console.error("Error updating work order status:", err);
        res.status(500).json({ error: "Failed to update status", details: err.message });
    }
});

// Update Work Order Details
router.patch("/:id/details", requireRole(["admin", "staff"]), async (req, res) => {
    const { id } = req.params;
    const { bay_assigned, assigned_staff_id, service_advisor_id, estimated_cost, initial_observations } = req.body;

    try {
        const query = `
            UPDATE work_order_data 
            SET 
                bay_assigned = COALESCE($1, bay_assigned),
                assigned_staff_id = COALESCE($2, assigned_staff_id),
                service_advisor_id = COALESCE($3, service_advisor_id),
                estimated_cost = COALESCE($4, estimated_cost),
                initial_observations = COALESCE($5, initial_observations),
                updated_at = CURRENT_TIMESTAMP
            WHERE work_order_id = $6
            RETURNING *;
        `;
        const result = await pool.query(query, [
            bay_assigned || null,
            assigned_staff_id ? parseInt(assigned_staff_id, 10) : null,
            service_advisor_id ? parseInt(service_advisor_id, 10) : null,
            estimated_cost !== undefined ? parseFloat(estimated_cost) : null,
            initial_observations !== undefined ? initial_observations : null,
            id,
        ]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: "Work order not found" });
        }

        await deleteCachePattern("garage:cache:workorders:*");
        await deleteCache(`garage:cache:workorder:details:${id}`);
        await deleteCachePattern("garage:cache:staff:*");

        res.json({ success: true, message: "Work order details updated", data: result.rows[0] });
    } catch (err) {
        console.error("Error updating work order details:", err);
        res.status(500).json({ error: "Failed to update work order details", details: err.message });
    }
});

// Line Items Management
router.post("/:id/items", requireRole(["admin", "staff"]), async (req, res) => {
    const { id } = req.params;
    let { item_type, part_id, description, quantity_or_hours, unit_price } = req.body;

    let price = parseFloat(unit_price);
    if ((isNaN(price) || price === null || unit_price === undefined || unit_price === '') && item_type === 'part' && part_id) {
        // Query next selling price according to shop FIFO/LIFO/Normal valuation method
        const settRes = await pool.query("SELECT COALESCE(valuation_method, 'fifo') AS valuation_method FROM workshop_settings WHERE id = 1");
        const vMethod = settRes.rows[0]?.valuation_method || 'fifo';
        const batchOrder = vMethod === 'lifo' ? 'ORDER BY created_at DESC, batch_id DESC' : 'ORDER BY created_at ASC, batch_id ASC';
        const batchRes = await pool.query(
            `SELECT selling_price FROM inventory_batches WHERE part_id = $1 AND quantity_remaining > 0 ${batchOrder} LIMIT 1;`,
            [part_id]
        );
        if (batchRes.rows.length > 0) {
            price = parseFloat(batchRes.rows[0].selling_price);
        } else {
            const partRes = await pool.query("SELECT selling_price FROM inventory_data WHERE part_id = $1;", [part_id]);
            price = parseFloat(partRes.rows[0]?.selling_price || 0);
        }
    }

    if (!item_type || !description || isNaN(price)) {
        return res.status(400).json({ error: "item_type, description, and valid unit_price are required." });
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const qty = parseFloat(quantity_or_hours) || 1.0;

        const insertItemQuery = `
            INSERT INTO work_order_items (
                work_order_id,
                item_type,
                part_id,
                description,
                quantity_or_hours,
                unit_price
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *;
        `;
        const itemResult = await client.query(insertItemQuery, [
            id,
            item_type,
            part_id ? parseInt(part_id, 10) : null,
            description.trim(),
            qty,
            price,
        ]);

        // If it's a part, decrement inventory stock and allocate from batches according to FIFO/LIFO/Normal
        if (item_type === "part" && part_id) {
            const pId = parseInt(part_id, 10);
            let neededQty = Math.round(qty);

            // 1. Get workshop valuation method
            const settRes = await client.query(
                "SELECT COALESCE(valuation_method, 'fifo') AS valuation_method FROM workshop_settings WHERE id = 1"
            );
            const valuationMethod = settRes.rows[0]?.valuation_method || 'fifo';

            // 2. Fetch active batches
            // LIFO: newest first (created_at DESC)
            // FIFO/Normal: oldest first (created_at ASC)
            const orderClause = valuationMethod === 'lifo' 
                ? 'ORDER BY created_at DESC, batch_id DESC' 
                : 'ORDER BY created_at ASC, batch_id ASC';

            const batchesRes = await client.query(
                `SELECT batch_id, quantity_remaining, unit_cost, selling_price 
                 FROM inventory_batches 
                 WHERE part_id = $1 AND quantity_remaining > 0 
                 ${orderClause} 
                 FOR UPDATE;`,
                [pId]
            );

            let allocatedFromBatches = false;
            for (const batch of batchesRes.rows) {
                if (neededQty <= 0) break;
                const deduct = Math.min(neededQty, batch.quantity_remaining);

                await client.query(
                    `UPDATE inventory_batches 
                     SET quantity_remaining = quantity_remaining - $1, updated_at = CURRENT_TIMESTAMP 
                     WHERE batch_id = $2;`,
                    [deduct, batch.batch_id]
                );

                await client.query(
                    `INSERT INTO work_order_item_allocations (item_id, batch_id, quantity, unit_cost, unit_price)
                     VALUES ($1, $2, $3, $4, $5);`,
                    [itemResult.rows[0].item_id, batch.batch_id, deduct, batch.unit_cost, batch.selling_price]
                );

                neededQty -= deduct;
                allocatedFromBatches = true;
            }

            // When batches are updated, trg_sync_inventory_batch_stock synchronizes inventory_data.stock_quantity automatically
            if (!allocatedFromBatches) {
                await client.query(
                    `UPDATE inventory_data 
                     SET stock_quantity = GREATEST(stock_quantity - $1, 0) 
                     WHERE part_id = $2;`,
                    [Math.round(qty), pId]
                );
            }
            await deleteCachePattern("garage:cache:inventory:*");
        }

        // Recalculate total_cost on work_order_data
        // 3NF Automated Sync: Total cost and pending invoice are updated atomically by database trigger
        const totalResult = await client.query(
            "SELECT total_cost FROM work_order_data WHERE work_order_id = $1;",
            [id]
        );

        await client.query("COMMIT");

        await deleteCachePattern("garage:cache:workorders:*");
        await deleteCache(`garage:cache:workorder:details:${id}`);
        await deleteCachePattern("garage:cache:invoices:*");
        await deleteCachePattern("garage:cache:owner:vehicles:*");
        await deleteCachePattern("garage:cache:vehicle:*");
        await deleteCachePattern("garage:cache:owners:*");

        res.status(201).json({
            success: true,
            message: "Item added to work order",
            item: itemResult.rows[0],
            newTotalCost: totalResult.rows[0]?.total_cost,
        });
    } catch (err) {
        await client.query("ROLLBACK");
        console.error("Error adding work order item:", err);
        res.status(500).json({ error: "Failed to add work order item", details: err.message });
    } finally {
        client.release();
    }
});

router.delete("/:id/items/:itemId", requireRole(["admin", "staff"]), async (req, res) => {
    const { id, itemId } = req.params;

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const itemRes = await client.query(
            "SELECT * FROM work_order_items WHERE item_id = $1 AND work_order_id = $2;",
            [parseInt(itemId, 10), id]
        );

        if (itemRes.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "Item not found" });
        }

        const deletedItem = itemRes.rows[0];

        if (deletedItem.item_type === "part" && deletedItem.part_id) {
            const allocRes = await client.query(
                "SELECT allocation_id, batch_id, quantity FROM work_order_item_allocations WHERE item_id = $1;",
                [deletedItem.item_id]
            );

            let restoredViaBatch = false;
            if (allocRes.rows.length > 0) {
                for (const alloc of allocRes.rows) {
                    await client.query(
                        `UPDATE inventory_batches 
                         SET quantity_remaining = quantity_remaining + $1, updated_at = CURRENT_TIMESTAMP 
                         WHERE batch_id = $2;`,
                        [alloc.quantity, alloc.batch_id]
                    );
                }
                await client.query("DELETE FROM work_order_item_allocations WHERE item_id = $1;", [deletedItem.item_id]);
                restoredViaBatch = true;
            } else {
                // Fallback for legacy records: restore to most recent batch
                const latestBatch = await client.query(
                    "SELECT batch_id FROM inventory_batches WHERE part_id = $1 ORDER BY created_at DESC LIMIT 1;",
                    [deletedItem.part_id]
                );
                if (latestBatch.rows.length > 0) {
                    await client.query(
                        "UPDATE inventory_batches SET quantity_remaining = quantity_remaining + $1 WHERE batch_id = $2;",
                        [Math.round(parseFloat(deletedItem.quantity_or_hours) || 1), latestBatch.rows[0].batch_id]
                    );
                    restoredViaBatch = true;
                }
            }

            if (!restoredViaBatch) {
                const returnQty = Math.round(parseFloat(deletedItem.quantity_or_hours) || 1);
                await client.query(
                    `UPDATE inventory_data 
                     SET stock_quantity = stock_quantity + $1 
                     WHERE part_id = $2;`,
                    [returnQty, parseInt(deletedItem.part_id, 10)]
                );
            }
            await deleteCachePattern("garage:cache:inventory:*");
        }

        // Delete the item record now that allocations have been safely restored to batches
        await client.query(
            "DELETE FROM work_order_items WHERE item_id = $1 AND work_order_id = $2;",
            [parseInt(itemId, 10), id]
        );

        // 3NF Automated Sync: Total cost and pending invoice are updated atomically by database trigger
        const totalResult = await client.query(
            "SELECT total_cost FROM work_order_data WHERE work_order_id = $1;",
            [id]
        );

        await client.query("COMMIT");

        await deleteCachePattern("garage:cache:workorders:*");
        await deleteCache(`garage:cache:workorder:details:${id}`);
        await deleteCachePattern("garage:cache:invoices:*");
        await deleteCachePattern("garage:cache:owner:vehicles:*");
        await deleteCachePattern("garage:cache:vehicle:*");
        await deleteCachePattern("garage:cache:owners:*");

        res.json({
            success: true,
            message: "Item removed",
            newTotalCost: totalResult.rows[0]?.total_cost,
        });
    } catch (err) {
        await client.query("ROLLBACK");
        console.error("Error deleting line item:", err);
        res.status(500).json({ error: "Failed to remove line item", details: err.message });
    } finally {
        client.release();
    }
});

// Media Management
router.post("/:id/media", requireRole(["admin", "staff"]), async (req, res) => {
    const { id } = req.params;
    const { file_url, file_type = "vehicle_condition" } = req.body;

    const cleanUrl = (file_url || "").trim();
    if (!cleanUrl) {
        return res.status(400).json({ error: "file_url is required." });
    }

    // Validate URL to prevent Stored XSS and SSRF attacks
    const isDataUrl = cleanUrl.startsWith("data:");
    if (isDataUrl) {
        const dataImageRegex = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;
        if (!dataImageRegex.test(cleanUrl)) {
            return res.status(400).json({
                error: "Invalid image data format. Only JPEG, PNG, WEBP, and GIF base64 images are supported.",
                code: "INVALID_MEDIA_DATA_URL",
            });
        }
    } else {
        let parsedUrl;
        try {
            parsedUrl = new URL(cleanUrl);
        } catch (urlErr) {
            return res.status(400).json({
                error: "Invalid media URL structure.",
                code: "INVALID_URL",
            });
        }

        if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
            return res.status(400).json({
                error: "Security error: Media URL must use HTTP or HTTPS protocol.",
                code: "FORBIDDEN_URL_PROTOCOL",
            });
        }

        const host = parsedUrl.hostname.toLowerCase();
        const isPrivateHost =
            host === "localhost" ||
            host === "127.0.0.1" ||
            host === "0.0.0.0" ||
            host === "::1" ||
            host === "169.254.169.254" ||
            /^10\./.test(host) ||
            /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host) ||
            /^192\.168\./.test(host);

        if (isPrivateHost) {
            return res.status(400).json({
                error: "Security error: Media URLs pointing to localhost or internal network IP ranges are prohibited.",
                code: "FORBIDDEN_SSRF_HOST",
            });
        }
    }

    const validTypes = ["vehicle_condition", "part_damage", "receipt", "other"];
    const sanitizedType = validTypes.includes(file_type) ? file_type : "vehicle_condition";

    try {
        const query = `
            INSERT INTO work_order_media (work_order_id, file_url, file_type)
            VALUES ($1, $2, $3)
            RETURNING *;
        `;
        const result = await pool.query(query, [id, file_url.trim(), sanitizedType]);

        await deleteCache(`garage:cache:workorder:details:${id}`);
        await deleteCachePattern("garage:cache:workorders:*");
        await deleteCachePattern("garage:cache:vehicle:*");

        res.status(201).json({ success: true, message: "Media attached successfully", data: result.rows[0] });
    } catch (err) {
        console.error("Error attaching media:", err);
        res.status(500).json({ error: "Failed to attach media", details: err.message });
    }
});

router.delete("/:id/media/:mediaId", requireRole(["admin", "staff"]), async (req, res) => {
    const { id, mediaId } = req.params;

    try {
        const query = `
            DELETE FROM work_order_media
            WHERE media_id = $1 AND work_order_id = $2
            RETURNING *;
        `;
        const result = await pool.query(query, [parseInt(mediaId, 10), id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: "Media item not found." });
        }

        await deleteCache(`garage:cache:workorder:details:${id}`);
        await deleteCachePattern("garage:cache:workorders:*");
        await deleteCachePattern("garage:cache:vehicle:*");

        res.json({ success: true, message: "Media removed successfully", data: result.rows[0] });
    } catch (err) {
        console.error("Error removing media:", err);
        res.status(500).json({ error: "Failed to remove media", details: err.message });
    }
});

export default router;
