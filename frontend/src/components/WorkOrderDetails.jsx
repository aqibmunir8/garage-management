import React, { useState, useEffect } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import TaxInvoiceModal from './TaxInvoiceModal';
import StyledLoading from './StyledLoading';
import VehicleVisual from './VehicleVisual';
import { useCurrency } from '../context/CurrencyContext';
import './css/WorkOrderDetails.css';
import { API_BASE_URL } from '../config/api';

const MEDIA_TYPE_META = {
    vehicle_condition: {
        label: 'Vehicle Condition',
        icon: 'directions_car',
        tagClass: 'tag-condition',
    },
    part_damage: {
        label: 'Part Damage',
        icon: 'warning',
        tagClass: 'tag-damage',
    },
    receipt: {
        label: 'Supplier Receipt',
        icon: 'receipt_long',
        tagClass: 'tag-receipt',
    },
    other: {
        label: 'Repair Progress & QC',
        icon: 'photo_camera',
        tagClass: 'tag-other',
    },
};

const CUSTOMER_STATUS_STEPS = [
    { key: 'scheduled', label: 'Scheduled (Online)', shortLabel: 'Scheduled', icon: 'calendar_month' },
    { key: 'received', label: 'Received (Vehicle Intake)', shortLabel: 'Received', icon: 'pending_actions' },
    { key: 'diagnosed', label: 'Diagnosed', shortLabel: 'Diagnosed', icon: 'handyman' },
    { key: 'in_progress', label: 'In Progress', shortLabel: 'In Progress', icon: 'build' },
    { key: 'ready', label: 'Ready for Pickup', shortLabel: 'Ready', icon: 'task_alt' },
    { key: 'completed', label: 'Completed (Picked Up)', shortLabel: 'Completed', icon: 'check_circle' },
];

const SHOP_STATUS_STEPS = [
    { key: 'received', label: 'Received', shortLabel: 'Received', icon: 'pending_actions' },
    { key: 'scheduled', label: 'Scheduled', shortLabel: 'Scheduled', icon: 'calendar_month' },
    { key: 'diagnosed', label: 'Diagnosed', shortLabel: 'Diagnosed', icon: 'handyman' },
    { key: 'in_progress', label: 'In Progress', shortLabel: 'In Progress', icon: 'build' },
    { key: 'ready', label: 'Ready for Pickup', shortLabel: 'Ready', icon: 'task_alt' },
    { key: 'completed', label: 'Completed (Picked Up)', shortLabel: 'Completed', icon: 'check_circle' },
];

export default function WorkOrderDetails() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { taxPercentage, formatCurrency, currency } = useCurrency();
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [order, setOrder] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [noteText, setNoteText] = useState('');
    const [isSubmittingNote, setIsSubmittingNote] = useState(false);
    const [notification, setNotification] = useState(null);
    const [activeLightboxMedia, setActiveLightboxMedia] = useState(null);

    // Invoice State
    const [invoiceData, setInvoiceData] = useState(null);
    const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
    const [isGeneratingInvoice, setIsGeneratingInvoice] = useState(false);

    // Full Activity Log Modal State
    const [isFullLogOpen, setIsFullLogOpen] = useState(false);

    // Modal state for adding Part/Labor
    const [isAddItemModalOpen, setIsAddItemModalOpen] = useState(false);
    const [itemType, setItemType] = useState('part');
    const [partSearchQuery, setPartSearchQuery] = useState('');
    const [inventoryList, setInventoryList] = useState([]);
    const [itemFormData, setItemFormData] = useState({
        part_id: '',
        description: '',
        quantity_or_hours: '1',
        unit_price: '',
    });
    const [isSubmittingItem, setIsSubmittingItem] = useState(false);
    const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
    const [deleteItemTarget, setDeleteItemTarget] = useState(null);
    const [isDeletingItem, setIsDeletingItem] = useState(false);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);

    // Edit Schedule Modal State (Admin)
    const [isEditScheduleModalOpen, setIsEditScheduleModalOpen] = useState(false);
    const [baysList, setBaysList] = useState([]);
    const [staffList, setStaffList] = useState([]);
    const [editScheduleForm, setEditScheduleForm] = useState({
        bay_id: 'B1',
        appointment_date: '',
        start_time: '',
        end_time: '',
        assigned_staff_id: '',
    });
    const [scheduleSlots, setScheduleSlots] = useState([]);
    const [isSlotsLoading, setIsSlotsLoading] = useState(false);
    const [isSavingSchedule, setIsSavingSchedule] = useState(false);

    const showNotification = (msg, type = 'success') => {
        setNotification({ msg, type });
        setTimeout(() => setNotification(null), 4000);
    };

    const handleDeleteOrder = async () => {
        if (!order || isDeleting) return;
        setIsDeleting(true);
        try {
            const res = await fetch(`${API_BASE_URL}/work-orders/${order.work_order_id}`, {
                method: 'DELETE',
            });
            const data = await res.json();
            if (!res.ok) {
                showNotification(data.error || 'Failed to delete work order.', 'error');
                return;
            }
            showNotification(`🗑️ Work Order [${order.work_order_id}] was deleted successfully!`, 'success');
            setIsDeleteModalOpen(false);
            setTimeout(() => {
                navigate('/work-orders');
            }, 600);
        } catch (err) {
            showNotification(`Error deleting work order: ${err.message}`, 'error');
        } finally {
            setIsDeleting(false);
        }
    };

    const fetchInvoiceDetails = async (targetId) => {
        if (!targetId) return;
        try {
            const res = await fetch(`${API_BASE_URL}/invoices/${encodeURIComponent(targetId)}`);
            if (res.ok) {
                const json = await res.json();
                if (json.success && json.data) {
                    setInvoiceData(json.data);
                } else {
                    setInvoiceData(null);
                }
            } else {
                setInvoiceData(null);
            }
        } catch (err) {
            setInvoiceData(null);
        }
    };

    const fetchOrderDetails = async () => {
        setIsLoading(true);
        try {
            const cleanId = id ? id.replace('#', '').trim() : '';
            if (!cleanId || cleanId.toLowerCase() === 'details') {
                const listRes = await fetch(`${API_BASE_URL}/work-orders`);
                if (listRes.ok) {
                    const listJson = await listRes.json();
                    if (listJson.success && Array.isArray(listJson.data) && listJson.data.length > 0) {
                        navigate(`/work-orders/${listJson.data[0].work_order_id}`, { replace: true });
                        return;
                    }
                }
                setIsLoading(false);
                setOrder(null);
                return;
            }

            const res = await fetch(`${API_BASE_URL}/work-orders/${encodeURIComponent(cleanId)}`);
            if (!res.ok) {
                showNotification('Failed to load work order from database', 'error');
                setOrder(null);
                return;
            }
            const json = await res.json();
            if (json.success && json.data) {
                setOrder(json.data);
                fetchInvoiceDetails(json.data.work_order_id);
            }
        } catch (err) {
            console.error('Error loading work order:', err);
            showNotification(`Database error: ${err.message}`, 'error');
        } finally {
            setIsLoading(false);
        }
    };

    const fetchInventoryForPicker = async () => {
        try {
            const res = await fetch(`${API_BASE_URL}/inventory/items`);
            if (res.ok) {
                const json = await res.json();
                if (json.success && Array.isArray(json.data)) {
                    setInventoryList(json.data);
                }
            }
        } catch (err) {
            console.error('Error fetching inventory for line item picker:', err);
        }
    };

    useEffect(() => {
        fetchOrderDetails();
        fetchInventoryForPicker();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    // Fetch bays and staff for Edit Schedule modal
    const fetchBaysAndStaff = async () => {
        try {
            const [baysRes, staffRes] = await Promise.all([
                fetch(`${API_BASE_URL}/bays`),
                fetch(`${API_BASE_URL}/staff`),
            ]);
            if (baysRes.ok) {
                const bJson = await baysRes.json();
                if (bJson.success && Array.isArray(bJson.data)) {
                    setBaysList(bJson.data.filter((b) => b.is_active !== false));
                }
            }
            if (staffRes.ok) {
                const sJson = await staffRes.json();
                if (sJson.success && Array.isArray(sJson.data)) {
                    setStaffList(sJson.data.filter((s) => s.status !== 'suspended'));
                }
            }
        } catch (err) {
            console.error('Error fetching bays and staff:', err);
        }
    };

    const fetchSlotsForEditSchedule = async (bayId, date) => {
        if (!bayId || !date) return;
        setIsSlotsLoading(true);
        try {
            const res = await fetch(`${API_BASE_URL}/bays/${encodeURIComponent(bayId)}/available-slots?date=${date}`);
            if (res.ok) {
                const json = await res.json();
                if (json.success && Array.isArray(json.slots)) {
                    setScheduleSlots(json.slots);
                }
            }
        } catch (err) {
            console.error('Error fetching slots for edit schedule:', err);
        } finally {
            setIsSlotsLoading(false);
        }
    };

    const handleOpenEditSchedule = () => {
        fetchBaysAndStaff();
        const initialBay = order?.appointment?.bay_id || order?.bay_assigned || 'B1';
        const initialDate = order?.appointment?.appointment_date || (order?.scheduled_start ? order.scheduled_start.substring(0, 10) : new Date().toISOString().substring(0, 10));
        const initialStart = order?.appointment?.start_time || (order?.scheduled_start ? order.scheduled_start.substring(11, 16) : '');
        const initialEnd = order?.appointment?.end_time || (order?.scheduled_end ? order.scheduled_end.substring(11, 16) : '');
        const initialStaff = order?.assigned_staff_id || '';

        setEditScheduleForm({
            bay_id: initialBay,
            appointment_date: initialDate,
            start_time: initialStart,
            end_time: initialEnd,
            assigned_staff_id: initialStaff,
        });
        setIsEditScheduleModalOpen(true);
        fetchSlotsForEditSchedule(initialBay, initialDate);
    };

    const handleSaveScheduleSubmit = async (e) => {
        e.preventDefault();
        if (!editScheduleForm.bay_id || !editScheduleForm.appointment_date || !editScheduleForm.start_time || !editScheduleForm.end_time) {
            showNotification('Please select bay, date, and time slot.', 'error');
            return;
        }

        setIsSavingSchedule(true);
        try {
            if (order.appointment?.appointment_id) {
                const res = await fetch(`${API_BASE_URL}/appointments/${encodeURIComponent(order.appointment.appointment_id)}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(editScheduleForm),
                });
                const json = await res.json();
                if (!res.ok) {
                    showNotification(json.error || 'Failed to update appointment', 'error');
                    return;
                }
                showNotification('🎉 Appointment schedule updated successfully!', 'success');
            } else {
                const res = await fetch(`${API_BASE_URL}/appointments/admin-appoint`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        work_order_id: order.work_order_id,
                        bay_id: editScheduleForm.bay_id,
                        appointment_date: editScheduleForm.appointment_date,
                        start_time: editScheduleForm.start_time,
                        end_time: editScheduleForm.end_time,
                        assigned_staff_id: editScheduleForm.assigned_staff_id,
                    }),
                });
                const json = await res.json();
                if (!res.ok) {
                    showNotification(json.error || 'Failed to assign bay schedule', 'error');
                    return;
                }
                showNotification('🎉 Vehicle scheduled to bay successfully!', 'success');
            }
            setIsEditScheduleModalOpen(false);
            fetchOrderDetails();
        } catch (err) {
            showNotification(`Error: ${err.message}`, 'error');
        } finally {
            setIsSavingSchedule(false);
        }
    };

    const handleFreeBaySchedule = async () => {
        if (!window.confirm('Are you sure you want to remove this schedule? The bay slot will be freed and status reverted to Received.')) return;
        setIsSavingSchedule(true);
        try {
            if (order.appointment?.appointment_id) {
                const res = await fetch(`${API_BASE_URL}/appointments/${encodeURIComponent(order.appointment.appointment_id)}?delete_work_order=false`, {
                    method: 'DELETE',
                });
                if (res.ok) {
                    showNotification('Appointment removed and bay slot freed!', 'info');
                    setIsEditScheduleModalOpen(false);
                    fetchOrderDetails();
                } else {
                    const json = await res.json();
                    showNotification(json.error || 'Failed to remove appointment', 'error');
                }
            } else {
                const res = await fetch(`${API_BASE_URL}/staff/work-orders/${encodeURIComponent(order.work_order_id)}/status`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: 'received' }),
                });
                if (res.ok) {
                    showNotification('Work order reverted to received phase!', 'info');
                    setIsEditScheduleModalOpen(false);
                    fetchOrderDetails();
                }
            }
        } catch (err) {
            showNotification(`Error: ${err.message}`, 'error');
        } finally {
            setIsSavingSchedule(false);
        }
    };

    // Handle Status Change
    const handleStatusChange = async (newStatus) => {
        if (!order || isUpdatingStatus) return;
        if (order.status === 'completed') {
            showNotification('Vehicle has been picked up (Completed). Status is permanently locked and cannot be changed.', 'warning');
            return;
        }
        setIsUpdatingStatus(true);
        try {
            const res = await fetch(`${API_BASE_URL}/staff/work-orders/${order.work_order_id}/status`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: newStatus }),
            });
            if (res.ok) {
                showNotification(`Status updated to ${newStatus.toUpperCase()}!`, 'success');
                fetchOrderDetails();
            } else {
                const errData = await res.json();
                showNotification(errData.error || 'Failed to update status', 'error');
            }
        } catch (err) {
            showNotification(`Error: ${err.message}`, 'error');
        } finally {
            setIsUpdatingStatus(false);
        }
    };

    // Add Internal Activity Note
    const handleAddNote = async (e) => {
        e.preventDefault();
        if (!noteText.trim() || !order) return;

        setIsSubmittingNote(true);
        try {
            const res = await fetch(`${API_BASE_URL}/work-orders/${order.work_order_id}/notes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note: noteText.trim() }),
            });

            if (res.ok) {
                showNotification('Activity note added to timeline', 'success');
                setNoteText('');
                fetchOrderDetails();
            } else {
                const errData = await res.json();
                showNotification(errData.error || 'Failed to add note', 'error');
            }
        } catch (err) {
            showNotification(`Error: ${err.message}`, 'error');
        } finally {
            setIsSubmittingNote(false);
        }
    };

    // Part selection in modal
    const handlePartSelect = (e) => {
        const partId = e.target.value;
        if (!partId) {
            setItemFormData((prev) => ({ ...prev, part_id: '', unit_price: '', description: '' }));
            return;
        }
        const selected = inventoryList.find((i) => i.part_id === parseInt(partId, 10));
        if (selected) {
            setItemFormData((prev) => ({
                ...prev,
                part_id: String(selected.part_id),
                description: `${selected.part_name} (${selected.sku})`,
                unit_price: String(selected.selling_price || '0.00'),
                quantity_or_hours: prev.quantity_or_hours || '1',
            }));
        }
    };

    // Invoice Handlers
    const handleCreateInvoice = async () => {
        if (!order) return;
        setIsGeneratingInvoice(true);
        try {
            const res = await fetch(`${API_BASE_URL}/invoices/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    work_order_id: order.work_order_id,
                    tax_percentage: taxPercentage,
                }),
            });
            const json = await res.json();
            if (res.ok && json.success) {
                showNotification('Tax Invoice created successfully!', 'success');
                // Fetch full invoice details
                const invRes = await fetch(`${API_BASE_URL}/invoices/${encodeURIComponent(json.data.invoice_id)}`);
                if (invRes.ok) {
                    const invJson = await invRes.json();
                    setInvoiceData(invJson.data);
                } else {
                    setInvoiceData(json.data);
                }
                setIsInvoiceModalOpen(true);
            } else {
                showNotification(json.error || 'Failed to generate invoice', 'error');
            }
        } catch (err) {
            showNotification(`Error: ${err.message}`, 'error');
        } finally {
            setIsGeneratingInvoice(false);
        }
    };

    const handleOpenInvoice = async () => {
        if (invoiceData) {
            setIsInvoiceModalOpen(true);
            return;
        }
        if (!order) return;
        try {
            const res = await fetch(`${API_BASE_URL}/invoices/${encodeURIComponent(order.work_order_id)}`);
            if (res.ok) {
                const json = await res.json();
                if (json.success && json.data) {
                    setInvoiceData(json.data);
                    setIsInvoiceModalOpen(true);
                    return;
                }
            }
            // If not existing yet and status is ready, create it
            if (order.status === 'ready') {
                handleCreateInvoice();
            }
        } catch (err) {
            if (order.status === 'ready') {
                handleCreateInvoice();
            }
        }
    };

    // Mark Invoice as Paid (Admin / Staff action)
    const handleMarkInvoicePaid = async () => {
        if (!invoiceData) return;
        try {
            const res = await fetch(`${API_BASE_URL}/invoices/${encodeURIComponent(invoiceData.invoice_id)}/status`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: 'paid' }),
            });
            const json = await res.json();
            if (res.ok && json.success) {
                showNotification('Invoice successfully marked as PAID!', 'success');
                fetchInvoiceDetails(order.work_order_id);
            } else {
                showNotification(json.error || 'Failed to update invoice status', 'error');
            }
        } catch (err) {
            showNotification(`Error: ${err.message}`, 'error');
        }
    };

    // Submit new Part / Labor line item
    const handleAddItemSubmit = async (e) => {
        e.preventDefault();
        if (!order) return;

        setIsSubmittingItem(true);
        try {
            const res = await fetch(`${API_BASE_URL}/staff/work-orders/${order.work_order_id}/items`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    item_type: itemType,
                    part_id: itemType === 'part' ? itemFormData.part_id : null,
                    description: itemFormData.description,
                    quantity_or_hours: itemFormData.quantity_or_hours,
                    unit_price: itemFormData.unit_price,
                }),
            });

            if (res.ok) {
                showNotification(`Added ${itemType.toUpperCase()} item to work order!`, 'success');
                setIsAddItemModalOpen(false);
                setItemFormData({ part_id: '', description: '', quantity_or_hours: '1', unit_price: '' });
                fetchOrderDetails();
            } else {
                const errJson = await res.json();
                showNotification(errJson.error || 'Failed to add item', 'error');
            }
        } catch (err) {
            showNotification(`Error: ${err.message}`, 'error');
        } finally {
            setIsSubmittingItem(false);
        }
    };

    // Delete Line item (Triggered from Modal Confirmation)
    const handleConfirmDeleteItem = async () => {
        if (!order || !deleteItemTarget || isDeletingItem) return;
        setIsDeletingItem(true);
        try {
            const res = await fetch(`${API_BASE_URL}/staff/work-orders/${order.work_order_id}/items/${deleteItemTarget.item_id}`, {
                method: 'DELETE',
            });
            if (res.ok) {
                showNotification('Line item removed and inventory stock restored!', 'info');
                setDeleteItemTarget(null);
                fetchOrderDetails();
            } else {
                const errData = await res.json();
                showNotification(errData.error || 'Failed to remove line item', 'error');
            }
        } catch (err) {
            showNotification(`Error: ${err.message}`, 'error');
        } finally {
            setIsDeletingItem(false);
        }
    };

    if (isLoading) {
        return (
            <div className="wo-details-layout">
                <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
                <div className="wo-details-wrapper loading-center">
                    <StyledLoading
                        message="Loading Work Order details from database..."
                        subtitle="Retrieving vehicle service timeline, assigned technicians & parts checklist"
                        icon="build"
                        badge="Work Order Sync"
                    />
                </div>
            </div>
        );
    }

    if (!order) {
        return (
            <div className="wo-details-layout">
                <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
                <div className="wo-details-wrapper loading-center">
                    <p style={{ color: 'var(--text-muted)', fontFamily: 'JetBrains Mono' }}>Work order not found.</p>
                    <button className="primary-btn" onClick={() => navigate('/work-orders')}>
                        Back to Work Orders
                    </button>
                </div>
            </div>
        );
    }

    // Financial totals: calculate from items breakdown, or fallback to intake total_cost / estimated_cost
    const itemsList = order.items || [];
    const itemsSum = itemsList.reduce(
        (sum, item) => sum + parseFloat(item.total_price || (item.quantity_or_hours * item.unit_price) || 0),
        0
    );
    const fallbackCost = parseFloat(order.total_cost || order.estimated_cost || 0);
    const subtotal = itemsList.length > 0 ? itemsSum : fallbackCost;
    const total = subtotal;

    // Timeline list
    const timelineList = order.timeline || [];

    // Current step index dynamically selected based on customer booking vs shop intake
    const statusSteps = order.booked_by === 'customer' ? CUSTOMER_STATUS_STEPS : SHOP_STATUS_STEPS;
    const currentStepIdx = statusSteps.findIndex((s) => s.key === order.status);

    return (
        <div className="wo-details-layout">
            {/* Sidebar */}
            <Sidebar
                isOpen={isSidebarOpen}
                onClose={() => setIsSidebarOpen(false)}
            />

            {/* Main Viewport */}
            <div className="wo-details-wrapper">
                {/* Header Bar */}
                <header className="details-header">
                    <div className="header-left">
                        <button
                            className="mobile-menu-btn"
                            onClick={() => setIsSidebarOpen(true)}
                            aria-label="Open Navigation Menu"
                        >
                            <span className="material-symbols-outlined">menu</span>
                        </button>
                        <h2 className="header-title">Work Order Details</h2>
                    </div>

                    <div className="header-actions">
                        <button className="icon-btn" onClick={fetchOrderDetails} title="Refresh Live Data">
                            <span className="material-symbols-outlined">refresh</span>
                        </button>
                    </div>
                </header>

                {/* Scrollable Main Workspace */}
                <main className="details-main">
                    <div className="content-container">
                        {/* Toast Alert */}
                        {notification && (
                            <div className={`details-toast toast-${notification.type}`}>
                                <span>{notification.msg}</span>
                            </div>
                        )}

                        {/* Top Page Control Header */}
                        <div className="page-header-row">
                            <div className="title-stack-with-visual">
                                <VehicleVisual
                                    size="md"
                                    type={order.vehicle_type}
                                    make={order.make}
                                    model={order.model}
                                    showBadge
                                    className="wo-header-visual"
                                />
                                <div className="title-stack">
                                    <div className="title-inline">
                                        <Link to="/work-orders" className="back-btn" aria-label="Go back">
                                            <span className="material-symbols-outlined">arrow_back</span>
                                        </Link>
                                        <h2 className="order-id">{order.work_order_id}</h2>
                                        <span className={`badge badge-${order.status === 'in_progress' ? 'warning' : order.status === 'ready' ? 'cyan' : order.status === 'completed' ? 'success' : 'info'} font-mono`}>
                                            {(order.status === 'ready' ? 'READY FOR PICKUP' : order.status === 'completed' ? 'COMPLETED (PICKED UP)' : order.status || 'received').replace('_', ' ').toUpperCase()}
                                        </span>
                                    </div>
                                    <p className="order-meta-desc">
                                        {order.year} {order.make} {order.model} • Plate: <strong className="font-mono">{order.license_plate || 'N/A'}</strong> • Owner: <strong>{order.owner_name}</strong> ({order.owner_phone}) • VIN: <span className="font-mono">{order.vin}</span>
                                    </p>
                                </div>
                            </div>

                            <div className="page-actions">
                                <button
                                    type="button"
                                    className="secondary-btn"
                                    onClick={() => navigate(`/staff/work-orders/${order.work_order_id}`)}
                                >
                                    <span className="material-symbols-outlined">engineering</span>
                                    <span>Staff Execution Hub</span>
                                </button>

                                {/* Invoice Creation Button: ONLY AVAILABLE WHEN STATUS IS READY FOR PICKUP */}
                                {order.status === 'ready' && !invoiceData && (
                                    <button
                                        type="button"
                                        className="primary-btn"
                                        onClick={handleCreateInvoice}
                                        disabled={isGeneratingInvoice}
                                        style={{
                                            backgroundColor: 'var(--accent-yellow)',
                                            color: 'var(--bg-olive-dark)',
                                            fontWeight: 700,
                                        }}
                                        title="Create official Tax Invoice for this vehicle"
                                    >
                                        <span className="material-symbols-outlined">receipt_long</span>
                                        <span>{isGeneratingInvoice ? 'Creating Invoice...' : 'Create Tax Invoice'}</span>
                                    </button>
                                )}

                                {/* View Invoice Button (When invoice already exists) */}
                                {invoiceData && (
                                    <button
                                        type="button"
                                        className="secondary-btn"
                                        onClick={handleOpenInvoice}
                                        title="View & Print official Tax Invoice"
                                    >
                                        <span className="material-symbols-outlined">receipt_long</span>
                                        <span>View Tax Invoice</span>
                                    </button>
                                )}

                                {/* Mark Invoice as Paid Button (When invoice exists and is unpaid) */}
                                {invoiceData && invoiceData.status !== 'paid' && (
                                    <button
                                        type="button"
                                        className="primary-btn"
                                        onClick={handleMarkInvoicePaid}
                                        style={{ backgroundColor: 'var(--status-success)', color: '#000', fontWeight: 700 }}
                                        title="Mark this invoice as settled and paid"
                                    >
                                        <span className="material-symbols-outlined">paid</span>
                                        <span>Mark as Paid</span>
                                    </button>
                                )}

                                {/* Invoice Paid Badge */}
                                {invoiceData && invoiceData.status === 'paid' && (
                                    <span className="badge badge-cyan font-mono" style={{ padding: '8px 12px', fontSize: '11px' }}>
                                        ✓ INVOICE PAID
                                    </span>
                                )}

                                {/* Delete Work Order Button (Only allowed in Received, Scheduled & Diagnosed phases) */}
                                {(order.status === 'received' || order.status === 'diagnosed' || order.status === 'scheduled') && (
                                    <button
                                        type="button"
                                        onClick={() => setIsDeleteModalOpen(true)}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                            backgroundColor: 'rgba(239, 68, 68, 0.12)',
                                            border: '1px solid rgba(239, 68, 68, 0.4)',
                                            color: '#B91C1C',
                                            padding: '8px 16px',
                                            borderRadius: '8px',
                                            fontFamily: "var(--font-mono)",
                                            fontSize: '12px',
                                            fontWeight: '700',
                                            cursor: 'pointer',
                                            transition: 'all 0.2s ease',
                                        }}
                                        title="Delete this work order completely (Available in Receive & Diagnose phases only)"
                                    >
                                        <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>delete</span>
                                        <span>Delete Order</span>
                                    </button>
                                )}

                                {/* Edit Schedule / Bay Assignment Button */}
                                {(order.status === 'scheduled' || order.bay_assigned || order.scheduled_start || order.appointment) && (
                                    <button
                                        type="button"
                                        onClick={handleOpenEditSchedule}
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '6px',
                                            backgroundColor: 'rgba(52, 211, 153, 0.12)',
                                            border: '1px solid rgba(52, 211, 153, 0.4)',
                                            color: '#15803D',
                                            padding: '8px 16px',
                                            borderRadius: '8px',
                                            fontFamily: "var(--font-mono)",
                                            fontSize: '12px',
                                            fontWeight: '700',
                                            cursor: 'pointer',
                                            transition: 'all 0.2s ease',
                                        }}
                                        title="Edit bay assignment, date, time slot or assigned technician"
                                    >
                                        <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>edit_calendar</span>
                                        <span>Edit Schedule</span>
                                    </button>
                                )}

                                {order.status !== 'ready' && order.status !== 'completed' && (
                                    <button
                                        type="button"
                                        className="primary-btn"
                                        onClick={() => handleStatusChange('ready')}
                                        title="Mark vehicle as repaired and ready for customer pickup"
                                    >
                                        <span className="material-symbols-outlined">task_alt</span>
                                        <span>Mark Ready for Pickup</span>
                                    </button>
                                )}

                                {order.status === 'ready' && (
                                    <button
                                        type="button"
                                        className="primary-btn"
                                        onClick={() => handleStatusChange('completed')}
                                        style={{ backgroundColor: 'var(--status-success)', color: '#000' }}
                                        title="Confirm customer has picked up their vehicle"
                                    >
                                        <span className="material-symbols-outlined">check_circle</span>
                                        <span>Confirm Owner Pickup & Complete</span>
                                    </button>
                                )}

                                {order.status === 'completed' && (
                                    <span className="badge badge-success font-mono" style={{ padding: '8px 14px', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                        <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>lock</span>
                                        <span>✓ CAR PICKED UP — STATUS LOCKED</span>
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Active Repair Status Stepper */}
                        <section className="stepper-card">
                            <div className="stepper-header-row">
                                <div className="stepper-title-group">
                                    <h3 className="section-title">Repair Lifecycle Status</h3>
                                    {order.booked_by === 'customer' && (
                                        <span className="customer-booking-badge">
                                            🌐 Customer Online Booking
                                        </span>
                                    )}
                                </div>
                                <div className="stepper-status-badge-group">
                                    {order.status === 'completed' ? (
                                        <span className="stepper-locked-badge">
                                            <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>lock</span>
                                            STATUS PERMANENTLY LOCKED (CAR PICKED UP)
                                        </span>
                                    ) : (
                                        <span className="stepper-current-stage-tag font-mono">
                                            CURRENT STAGE: <strong className="text-accent">{statusSteps[currentStepIdx]?.label || (order.status || '').toUpperCase()}</strong>
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Adaptive Stage-to-Stage Stepper Track (No Scroller, 100% Screen Responsive) */}
                            <div className="stepper-stages-track">
                                {statusSteps.map((step, idx) => {
                                    const isCompleted = currentStepIdx > -1 && currentStepIdx > idx;
                                    const isActive = currentStepIdx === idx;
                                    const isPending = currentStepIdx === -1 || currentStepIdx < idx;
                                    const isLocked = order.status === 'completed';
                                    const hasLeftLine = idx > 0;
                                    const isLineFilled = currentStepIdx > -1 && currentStepIdx >= idx;

                                    return (
                                        <div
                                            key={step.key}
                                            className={`stepper-stage ${isCompleted ? 'is-completed' : ''} ${isActive ? 'is-active' : ''} ${isPending ? 'is-pending' : ''} ${isLocked ? 'is-locked' : ''}`}
                                            onClick={isLocked ? undefined : () => handleStatusChange(step.key)}
                                            onKeyDown={(e) => {
                                                if (!isLocked && (e.key === 'Enter' || e.key === ' ')) {
                                                    e.preventDefault();
                                                    handleStatusChange(step.key);
                                                }
                                            }}
                                            role="button"
                                            tabIndex={isLocked ? -1 : 0}
                                            title={isLocked ? "Car picked up — status is permanently locked" : `Click to transition to ${step.label}`}
                                        >
                                            {/* Stage Node Row with Full Left Connector */}
                                            <div className="stage-node-row">
                                                {/* Full line on the left side: connects previous stage (idx - 1) to this stage (idx) */}
                                                {hasLeftLine && (
                                                    <div className="stage-connector-full">
                                                        <div className={`connector-fill ${isLineFilled ? 'filled' : ''}`} />
                                                    </div>
                                                )}

                                                {/* Circle Node */}
                                                <div className={`stage-circle ${isActive ? 'pulse-glow' : ''}`}>
                                                    <span className="material-symbols-outlined">
                                                        {isCompleted ? 'check' : step.icon}
                                                    </span>
                                                    {isActive && <span className="stage-active-pulse-ring" />}
                                                </div>
                                            </div>

                                            {/* Stage Metadata / Label */}
                                            <div className="stage-meta">
                                                <span className="stage-step-num font-mono">
                                                    {isCompleted ? `STEP 0${idx + 1} ✓` : `STEP 0${idx + 1}`}
                                                </span>
                                                <span className="stage-label">
                                                    <span className="label-full">{step.label}</span>
                                                    <span className="label-short">{step.shortLabel || step.label}</span>
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>

                        {/* Two Column Grid Section */}
                        <div className="details-grid">
                            {/* Left Column (Required Work & Items Table) */}
                            <div className="left-column">
                                {/* Required Work / Observations Card */}
                                <article className="info-card">
                                    <div className="card-header-row">
                                        <h3>Required Work & Observations</h3>
                                        <div className="badge-meta-row">
                                            {order.bay_assigned && (
                                                <span className="meta-pill">📍 {order.bay_assigned}</span>
                                            )}
                                            {order.assigned_staff_name && (
                                                <span className="meta-pill">🔧 {order.assigned_staff_name}</span>
                                            )}
                                        </div>
                                    </div>
                                    <p className="work-description">
                                        {order.initial_observations || 'No initial observations recorded for this vehicle intake.'}
                                    </p>
                                </article>

                                {/* Parts & Labor Breakdown Card */}
                                <article className="info-card">
                                    <div className="card-header-row">
                                        <h3>Parts & Labor (Bill of Materials)</h3>
                                        <div className="header-btn-group">
                                            <button
                                                type="button"
                                                className="secondary-btn-sm"
                                                onClick={() => {
                                                    setItemType('part');
                                                    fetchInventoryForPicker();
                                                    setIsAddItemModalOpen(true);
                                                }}
                                            >
                                                <span className="material-symbols-outlined">add</span>
                                                <span>Add Part</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="secondary-btn-sm"
                                                onClick={() => {
                                                    setItemType('labor');
                                                    fetchInventoryForPicker();
                                                    setIsAddItemModalOpen(true);
                                                }}
                                            >
                                                <span className="material-symbols-outlined">handyman</span>
                                                <span>Add Labor</span>
                                            </button>
                                        </div>
                                    </div>

                                    <div className="table-responsive">
                                        <table className="breakdown-table">
                                            <thead>
                                                <tr>
                                                    <th>Type</th>
                                                    <th>Description / SKU</th>
                                                    <th className="text-right">Qty/Hrs</th>
                                                    <th className="text-right">Unit Price</th>
                                                    <th className="text-right">Total</th>
                                                    <th></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {itemsList.length === 0 ? (
                                                    <tr>
                                                        <td colSpan="6" className="empty-items-cell">
                                                            No parts or labor line items added yet. Click "+ Add Part" or "+ Add Labor" above.
                                                        </td>
                                                    </tr>
                                                ) : (
                                                    itemsList.map((item) => (
                                                        <tr key={item.item_id} className="table-row">
                                                            <td>
                                                                <span
                                                                    className={`type-tag ${
                                                                        item.item_type === 'part' ? 'tag-part' : 'tag-labor'
                                                                    }`}
                                                                >
                                                                    {item.item_type.toUpperCase()}
                                                                </span>
                                                            </td>
                                                            <td>
                                                                <div className="item-title">{item.description}</div>
                                                                {item.sku && (
                                                                    <div className="item-sku font-mono">SKU: {item.sku}</div>
                                                                )}
                                                            </td>
                                                            <td className="text-right font-mono">
                                                                {parseFloat(item.quantity_or_hours).toFixed(1)}
                                                            </td>
                                                            <td className="text-right font-mono">
                                                                {formatCurrency(item.unit_price)}
                                                            </td>
                                                            <td className="text-right font-mono highlight">
                                                                {formatCurrency(item.total_price || (item.quantity_or_hours * item.unit_price) || 0)}
                                                            </td>
                                                            <td className="text-right">
                                                                <button
                                                                    type="button"
                                                                    className="delete-item-icon-btn"
                                                                    title="Remove Line Item from Work Order"
                                                                    onClick={() => setDeleteItemTarget(item)}
                                                                >
                                                                    <span className="material-symbols-outlined">delete</span>
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    ))
                                                )}
                                            </tbody>
                                            <tfoot>
                                                <tr className="total-row">
                                                    <td colSpan="3"></td>
                                                    <td className="text-right total-label font-mono">
                                                        {itemsList.length === 0 && fallbackCost > 0 ? 'Estimated Total' : 'Grand Total'}
                                                    </td>
                                                    <td className="text-right total-amount font-mono" colSpan="2">
                                                        {formatCurrency(total)}
                                                    </td>
                                                </tr>
                                            </tfoot>
                                        </table>
                                    </div>
                                </article>

                                {/* Vehicle Condition & Inspection Photos Card */}
                                <article className="info-card">
                                    <div className="card-header-row">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <span className="material-symbols-outlined" style={{ fontSize: '20px', color: 'var(--accent-yellow)' }}>
                                                photo_camera
                                            </span>
                                            <h3>Inspection Photos & Car Media</h3>
                                            {order.media && order.media.length > 0 && (
                                                <span className="font-mono" style={{ backgroundColor: 'rgba(217, 72, 15, 0.25)', color: 'var(--accent-yellow)', padding: '2px 8px', borderRadius: '12px', fontSize: '11px', fontWeight: 700 }}>
                                                    {order.media.length}
                                                </span>
                                            )}
                                        </div>
                                        {order.media && order.media.length > 0 && (
                                            <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                                                Click photo to enlarge
                                            </span>
                                        )}
                                    </div>

                                    {order.media && order.media.length > 0 ? (
                                        <div className="wo-media-grid">
                                            {order.media.map((m) => {
                                                const meta = MEDIA_TYPE_META[m.file_type] || MEDIA_TYPE_META.vehicle_condition;
                                                const dateStr = m.uploaded_at
                                                    ? new Date(m.uploaded_at).toLocaleDateString('en-US', {
                                                          month: 'short',
                                                          day: 'numeric',
                                                          hour: '2-digit',
                                                          minute: '2-digit',
                                                      })
                                                    : 'Recorded photo';

                                                return (
                                                    <div
                                                        key={m.media_id}
                                                        className="wo-media-thumb-card"
                                                        onClick={() => setActiveLightboxMedia(m)}
                                                        title="Click to view fullscreen photo"
                                                    >
                                                        <div className="wo-media-img-container">
                                                            <img
                                                                src={m.file_url}
                                                                alt="Vehicle inspection record"
                                                                className="wo-media-img"
                                                                loading="lazy"
                                                            />
                                                            <div className="wo-media-hover-overlay">
                                                                <span className="material-symbols-outlined" style={{ fontSize: '22px' }}>zoom_in</span>
                                                                <span>Inspect</span>
                                                            </div>
                                                        </div>
                                                        <div className="wo-media-caption">
                                                            <span className={`media-tag-pill ${meta.tagClass}`}>
                                                                <span className="material-symbols-outlined" style={{ fontSize: '12px' }}>
                                                                    {meta.icon}
                                                                </span>
                                                                <span>{meta.label}</span>
                                                            </span>
                                                            <span className="wo-media-date">{dateStr}</span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className="empty-media-box" style={{ padding: '24px 16px', textAlign: 'center', backgroundColor: 'rgba(0,0,0,0.2)', borderRadius: '8px', border: '1px dashed var(--border-glass)' }}>
                                            <span className="material-symbols-outlined" style={{ fontSize: '36px', color: 'var(--text-muted)' }}>
                                                no_photography
                                            </span>
                                            <p style={{ margin: '6px 0 0', fontSize: '12.5px', color: 'var(--text-muted)' }}>
                                                No vehicle inspection photos have been uploaded for this work order yet.
                                            </p>
                                        </div>
                                    )}
                                </article>
                            </div>

                            {/* Right Column (Activity Timeline & Notes - Constrained Height) */}
                            <div className="right-column">
                                <article className="info-card timeline-card">
                                    <div className="card-header-row">
                                        <h3>Activity Log & Audit Trail</h3>
                                        {timelineList.length > 0 && (
                                            <button
                                                type="button"
                                                className="see-full-log-btn"
                                                onClick={() => setIsFullLogOpen(true)}
                                                title="View complete activity history"
                                            >
                                                <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>history</span>
                                                <span>See Full Log ({timelineList.length})</span>
                                            </button>
                                        )}
                                    </div>

                                    <div className="timeline-wrapper-contained">
                                        {timelineList.length === 0 ? (
                                            <p style={{ color: 'var(--text-muted)', fontSize: '12px', padding: '16px 0', fontFamily: 'JetBrains Mono' }}>
                                                No activity logs recorded yet.
                                            </p>
                                        ) : (
                                            timelineList.slice(0, 4).map((entry, idx) => {
                                                const timeStr = entry.created_at
                                                    ? new Date(entry.created_at).toLocaleDateString('en-US', {
                                                          month: 'short',
                                                          day: 'numeric',
                                                          hour: '2-digit',
                                                          minute: '2-digit',
                                                      })
                                                    : 'Recent';

                                                return (
                                                    <div
                                                        key={entry.log_id || idx}
                                                        className={`timeline-row ${idx === 0 ? 'is-latest' : ''}`}
                                                    >
                                                        <span className="timeline-node"></span>
                                                        <span className="timeline-timestamp font-mono">{timeStr}</span>
                                                        <div className="timeline-box">
                                                            <p className="timeline-text">{entry.description}</p>
                                                            {entry.staff_name && (
                                                                <span className="timeline-author">By: {entry.staff_name}</span>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        )}

                                        {timelineList.length > 4 && (
                                            <div style={{ textAlign: 'center', padding: '4px 0' }}>
                                                <button
                                                    type="button"
                                                    className="expand-log-pill-btn"
                                                    onClick={() => setIsFullLogOpen(true)}
                                                >
                                                    + {timelineList.length - 4} older activity entries... View Full Log
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    <form onSubmit={handleAddNote} className="note-form">
                                        <input
                                            type="text"
                                            placeholder="Add internal note to audit trail..."
                                            value={noteText}
                                            onChange={(e) => setNoteText(e.target.value)}
                                            disabled={isSubmittingNote}
                                        />
                                        <button type="submit" aria-label="Send note" disabled={isSubmittingNote}>
                                            <span className="material-symbols-outlined">send</span>
                                        </button>
                                    </form>
                                </article>
                            </div>
                        </div>
                    </div>
                </main>
            </div>

            {/* Modal: Full Activity Log List */}
            {isFullLogOpen && (
                <div className="wo-modal-overlay" onClick={() => setIsFullLogOpen(false)}>
                    <div className="wo-modal-content" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header-row">
                            <div className="modal-title-wrap">
                                <span className="material-symbols-outlined modal-icon">history</span>
                                <h3>Complete Activity Log ({timelineList.length} Events)</h3>
                            </div>
                            <button
                                type="button"
                                className="modal-close-icon"
                                onClick={() => setIsFullLogOpen(false)}
                            >
                                <span className="material-symbols-outlined">close</span>
                            </button>
                        </div>

                        <div style={{ maxHeight: '480px', overflowY: 'auto', paddingRight: '8px' }}>
                            <div className="timeline-wrapper" style={{ margin: '16px 0 16px 12px' }}>
                                {timelineList.map((entry, idx) => {
                                    const timeStr = entry.created_at
                                        ? new Date(entry.created_at).toLocaleDateString('en-US', {
                                              month: 'short',
                                              day: 'numeric',
                                              hour: '2-digit',
                                              minute: '2-digit',
                                          })
                                        : 'Recent';

                                    return (
                                        <div
                                            key={entry.log_id || idx}
                                            className={`timeline-row ${idx === 0 ? 'is-latest' : ''}`}
                                        >
                                            <span className="timeline-node"></span>
                                            <span className="timeline-timestamp font-mono">{timeStr}</span>
                                            <div className="timeline-box">
                                                <p className="timeline-text">{entry.description}</p>
                                                {entry.staff_name && (
                                                    <span className="timeline-author">By: {entry.staff_name}</span>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="modal-footer-row">
                            <button
                                type="button"
                                className="primary-btn"
                                onClick={() => setIsFullLogOpen(false)}
                            >
                                Close Log
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Official Tax Invoice PDF & Print */}
            {isInvoiceModalOpen && (
                <TaxInvoiceModal
                    invoice={invoiceData || {
                        ...order,
                        subtotal: total,
                        tax_percentage: taxPercentage,
                        tax_amount: total * (taxPercentage / 100),
                        total_amount: total * (1 + (taxPercentage / 100)),
                        date_issued: new Date().toISOString().split('T')[0],
                    }}
                    onClose={() => setIsInvoiceModalOpen(false)}
                    onInvoiceUpdated={(updated) => {
                        setInvoiceData(updated);
                        showNotification(`Invoice tax rate saved: ${updated.tax_percentage}%`, 'success');
                    }}
                />
            )}

            {/* Modal Overlay: Add Part / Labor Line Item */}
            {isAddItemModalOpen && (
                <div className="wo-modal-overlay">
                    <div className="wo-modal-content">
                        <div className="modal-header-row">
                            <div className="modal-title-wrap">
                                <span className="material-symbols-outlined modal-icon">
                                    {itemType === 'part' ? 'inventory_2' : 'build'}
                                </span>
                                <h3>{itemType === 'part' ? 'Add Inventory Part' : 'Add Labor Hours'}</h3>
                            </div>
                            <button
                                type="button"
                                className="modal-close-icon"
                                onClick={() => setIsAddItemModalOpen(false)}
                            >
                                <span className="material-symbols-outlined">close</span>
                            </button>
                        </div>

                        <form onSubmit={handleAddItemSubmit} className="wo-modal-form">
                            {itemType === 'part' && (
                                <div className="form-group">
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                        <label style={{ margin: 0 }}>SELECT SPARE PART FROM INVENTORY</label>
                                        <span style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>
                                            {inventoryList.length} items loaded
                                        </span>
                                    </div>
                                    <input
                                        type="text"
                                        placeholder="🔍 Filter parts by name or SKU..."
                                        value={partSearchQuery}
                                        onChange={(e) => setPartSearchQuery(e.target.value)}
                                        className="modal-input"
                                        style={{ marginBottom: '8px', padding: '6px 10px', fontSize: '13px' }}
                                    />
                                    <select
                                        value={itemFormData.part_id}
                                        onChange={handlePartSelect}
                                        className="modal-input"
                                    >
                                        <option value="">-- Choose from inventory_data --</option>
                                        {inventoryList
                                            .filter((inv) => {
                                                if (!partSearchQuery.trim()) return true;
                                                const q = partSearchQuery.toLowerCase();
                                                return (
                                                    (inv.part_name && inv.part_name.toLowerCase().includes(q)) ||
                                                    (inv.sku && inv.sku.toLowerCase().includes(q)) ||
                                                    (inv.category && inv.category.toLowerCase().includes(q))
                                                );
                                            })
                                            .map((inv) => {
                                                const stock = parseInt(inv.stock_quantity ?? inv.stock, 10) || 0;
                                                const stockBadge = stock <= 0 ? '🔴 Out of Stock' : stock <= 5 ? `⚠️ Low (${stock})` : `🟢 Stock: ${stock}`;
                                                return (
                                                    <option key={inv.part_id} value={inv.part_id}>
                                                        {inv.part_name} ({inv.sku}) • {stockBadge} • {formatCurrency(inv.selling_price)}
                                                    </option>
                                                );
                                            })}
                                    </select>
                                </div>
                            )}

                            <div className="form-group">
                                <label>DESCRIPTION *</label>
                                <input
                                    type="text"
                                    placeholder={itemType === 'part' ? 'Part title' : 'e.g. Brake Caliper Replacement & Fluid Flush'}
                                    value={itemFormData.description}
                                    onChange={(e) => setItemFormData({ ...itemFormData, description: e.target.value })}
                                    className="modal-input"
                                    required
                                />
                            </div>

                            <div className="form-grid-2col">
                                <div className="form-group">
                                    <label>{itemType === 'part' ? 'QUANTITY' : 'HOURS'} *</label>
                                    <input
                                        type="number"
                                        step={itemType === 'part' ? '1' : 'any'}
                                        min={itemType === 'part' ? '1' : '0.1'}
                                        value={itemFormData.quantity_or_hours}
                                        onChange={(e) => setItemFormData({ ...itemFormData, quantity_or_hours: e.target.value })}
                                        className="modal-input font-mono"
                                        required
                                    />
                                </div>

                                <div className="form-group">
                                    <label>UNIT PRICE / RATE ({currency?.code || currency?.symbol || '$'}) *</label>
                                    <input
                                        type="number"
                                        step="any"
                                        min="0"
                                        placeholder="0.00"
                                        value={itemFormData.unit_price}
                                        onChange={(e) => setItemFormData({ ...itemFormData, unit_price: e.target.value })}
                                        className="modal-input font-mono"
                                        required
                                    />
                                </div>
                            </div>

                            <div className="modal-footer-row">
                                <button
                                    type="button"
                                    className="modal-cancel-btn"
                                    onClick={() => setIsAddItemModalOpen(false)}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="primary-btn"
                                    disabled={isSubmittingItem}
                                >
                                    {isSubmittingItem ? 'Adding Item...' : 'Add to Work Order'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal Overlay: Delete Confirmation */}
            {isDeleteModalOpen && order && (
                <div
                    style={{
                        position: 'fixed',
                        inset: 0,
                        backgroundColor: 'rgba(0, 0, 0, 0.75)',
                        backdropFilter: 'blur(8px)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 9999,
                        padding: '16px',
                    }}
                    onClick={() => !isDeleting && setIsDeleteModalOpen(false)}
                >
                    <div
                        style={{
                            backgroundColor: 'var(--bg-olive-card, var(--surface-sheet))',
                            border: '1px solid rgba(239, 68, 68, 0.4)',
                            borderRadius: '12px',
                            maxWidth: '480px',
                            width: '100%',
                            padding: '24px',
                            boxShadow: '0 20px 40px rgba(0, 0, 0, 0.6)',
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                            <div
                                style={{
                                    width: '40px',
                                    height: '40px',
                                    borderRadius: '8px',
                                    backgroundColor: 'rgba(239, 68, 68, 0.15)',
                                    color: '#B91C1C',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                }}
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: '24px' }}>warning</span>
                            </div>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--text-main, var(--ink-primary))' }}>
                                    Delete Work Order
                                </h3>
                                <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted, var(--ink-secondary))' }}>
                                    Confirm complete removal from workshop queue
                                </p>
                            </div>
                        </div>

                        <div
                            style={{
                                backgroundColor: 'rgba(22, 30, 24, 0.8)',
                                border: '1px solid rgba(217, 72, 15, 0.25)',
                                borderRadius: '8px',
                                padding: '14px',
                                marginBottom: '16px',
                            }}
                        >
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Work Order ID:</span>
                                <strong style={{ fontFamily: 'monospace', color: 'var(--accent-yellow)' }}>{order.work_order_id}</strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Vehicle:</span>
                                <strong>{order.year} {order.make} {order.model}</strong>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Owner:</span>
                                <span>{order.owner_name}</span>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Current Phase:</span>
                                <span
                                    style={{
                                        textTransform: 'uppercase',
                                        fontSize: '11px',
                                        fontWeight: 700,
                                        color: '#0369A1',
                                        backgroundColor: 'rgba(56, 189, 248, 0.12)',
                                        padding: '2px 8px',
                                        borderRadius: '4px',
                                    }}
                                >
                                    {order.status}
                                </span>
                            </div>
                        </div>

                        <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: '1.5', margin: '0 0 20px 0' }}>
                            Are you sure you want to delete this work order? Any allocated parts will be automatically returned back to inventory stock.
                        </p>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                            <button
                                type="button"
                                onClick={() => setIsDeleteModalOpen(false)}
                                disabled={isDeleting}
                                style={{
                                    height: '38px',
                                    padding: '0 16px',
                                    backgroundColor: 'transparent',
                                    border: '1px solid var(--border-glass, rgba(217, 72, 15, 0.25))',
                                    color: 'var(--text-muted)',
                                    borderRadius: '6px',
                                    cursor: 'pointer',
                                    fontSize: '13px',
                                }}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleDeleteOrder}
                                disabled={isDeleting}
                                style={{
                                    height: '38px',
                                    padding: '0 18px',
                                    backgroundColor: '#ef4444',
                                    border: 'none',
                                    color: '#ffffff',
                                    borderRadius: '6px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    fontSize: '13px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                }}
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>delete</span>
                                {isDeleting ? 'Deleting...' : 'Delete Work Order'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Delete Line Item Confirmation Overlay */}
            {deleteItemTarget && (
                <div
                    style={{
                        position: 'fixed',
                        inset: 0,
                        backgroundColor: 'rgba(0, 0, 0, 0.75)',
                        backdropFilter: 'blur(8px)',
                        zIndex: 9999,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '20px',
                    }}
                    onClick={() => !isDeletingItem && setDeleteItemTarget(null)}
                >
                    <div
                        style={{
                            width: '100%',
                            maxWidth: '460px',
                            backgroundColor: 'var(--bg-surface, #141716)',
                            border: '1px solid rgba(239, 68, 68, 0.4)',
                            borderRadius: '12px',
                            padding: '24px',
                            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.8)',
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <div
                                    style={{
                                        width: '36px',
                                        height: '36px',
                                        borderRadius: '8px',
                                        backgroundColor: 'rgba(239, 68, 68, 0.15)',
                                        color: '#B91C1C',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <span className="material-symbols-outlined" style={{ fontSize: '22px' }}>warning</span>
                                </div>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--ink-primary)' }}>
                                        Remove Line Item
                                    </h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                                        Confirm removal from bill of materials
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                style={{
                                    background: 'none',
                                    border: 'none',
                                    color: 'var(--text-muted)',
                                    cursor: 'pointer',
                                }}
                                onClick={() => setDeleteItemTarget(null)}
                                disabled={isDeletingItem}
                            >
                                <span className="material-symbols-outlined">close</span>
                            </button>
                        </div>

                        {/* Item Details Box */}
                        <div
                            style={{
                                backgroundColor: 'rgba(0, 0, 0, 0.3)',
                                border: '1px solid rgba(217, 72, 15, 0.25)',
                                borderRadius: '8px',
                                padding: '14px',
                                margin: '16px 0',
                            }}
                        >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                <span
                                    className={`type-tag ${
                                        deleteItemTarget.item_type === 'part' ? 'tag-part' : 'tag-labor'
                                    }`}
                                >
                                    {deleteItemTarget.item_type.toUpperCase()}
                                </span>
                                <span style={{ fontFamily: 'monospace', color: 'var(--accent-yellow)', fontWeight: 700, fontSize: '15px' }}>
                                    {formatCurrency(deleteItemTarget.total_price || (deleteItemTarget.quantity_or_hours * deleteItemTarget.unit_price) || 0)}
                                </span>
                            </div>
                            <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-main, var(--ink-primary))', marginBottom: '4px' }}>
                                {deleteItemTarget.description}
                            </div>
                            {deleteItemTarget.sku && (
                                <div style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'monospace', marginBottom: '6px' }}>
                                    SKU: {deleteItemTarget.sku}
                                </div>
                            )}
                            <div style={{ fontSize: '12px', color: 'var(--text-muted)', display: 'flex', gap: '16px', marginTop: '6px' }}>
                                <span>Quantity / Hours: <strong style={{ color: 'var(--ink-primary)' }}>{parseFloat(deleteItemTarget.quantity_or_hours).toFixed(2)}</strong></span>
                                <span>Rate: <strong style={{ color: 'var(--ink-primary)' }}>{formatCurrency(deleteItemTarget.unit_price)}</strong></span>
                            </div>
                        </div>

                        <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: '1.5', margin: '0 0 20px 0' }}>
                            🛡️ <strong>Stock Restoration:</strong> If this is an inventory spare part, the allocated quantity will be automatically returned to parts inventory stock.
                        </p>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                            <button
                                type="button"
                                onClick={() => setDeleteItemTarget(null)}
                                disabled={isDeletingItem}
                                style={{
                                    height: '38px',
                                    padding: '0 16px',
                                    backgroundColor: 'transparent',
                                    border: '1px solid var(--border-glass, rgba(217, 72, 15, 0.25))',
                                    color: 'var(--text-muted)',
                                    borderRadius: '6px',
                                    cursor: 'pointer',
                                    fontSize: '13px',
                                }}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmDeleteItem}
                                disabled={isDeletingItem}
                                style={{
                                    height: '38px',
                                    padding: '0 18px',
                                    backgroundColor: '#ef4444',
                                    border: 'none',
                                    color: '#ffffff',
                                    borderRadius: '6px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    fontSize: '13px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                }}
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>delete</span>
                                {isDeletingItem ? 'Removing Item...' : 'Remove Line Item'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Fullscreen Lightbox Modal for Inspection Photos */}
            {activeLightboxMedia && (
                <div className="lightbox-overlay" onClick={() => setActiveLightboxMedia(null)}>
                    <div className="lightbox-content-box" onClick={(e) => e.stopPropagation()}>
                        <div className="lightbox-header-bar">
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                {(() => {
                                    const meta = MEDIA_TYPE_META[activeLightboxMedia.file_type] || MEDIA_TYPE_META.vehicle_condition;
                                    return (
                                        <span className={`media-tag-pill ${meta.tagClass}`} style={{ fontSize: '12px', padding: '4px 10px' }}>
                                            <span className="material-symbols-outlined" style={{ fontSize: '15px' }}>{meta.icon}</span>
                                            <span>{meta.label}</span>
                                        </span>
                                    );
                                })()}
                                <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                                    {activeLightboxMedia.uploaded_at
                                        ? new Date(activeLightboxMedia.uploaded_at).toLocaleString('en-US')
                                        : 'Inspection Record'}
                                </span>
                            </div>

                            <button
                                type="button"
                                className="modal-close"
                                onClick={() => setActiveLightboxMedia(null)}
                                style={{ color: '#fff' }}
                                title="Close fullscreen view"
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: '24px' }}>close</span>
                            </button>
                        </div>

                        <img
                            src={activeLightboxMedia.file_url}
                            alt="Vehicle inspection record"
                            className="lightbox-img-full"
                        />

                        <div className="lightbox-footer-bar">
                            <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                                Work Order: <strong>{order?.work_order_id}</strong> • Vehicle: <strong>{order?.make} {order?.model} ({order?.license_plate})</strong>
                            </span>
                        </div>
                    </div>
                </div>
            )}

            {/* Edit Schedule / Bay Appointment Modal (Admin) */}
            {isEditScheduleModalOpen && (
                <div
                    className="modal-overlay"
                    style={{
                        position: 'fixed',
                        inset: 0,
                        backgroundColor: 'rgba(0, 0, 0, 0.8)',
                        backdropFilter: 'blur(8px)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        zIndex: 9999,
                        padding: '16px',
                    }}
                    onClick={() => setIsEditScheduleModalOpen(false)}
                >
                    <div
                        style={{
                            width: '100%',
                            maxWidth: '560px',
                            backgroundColor: 'var(--surface-canvas)',
                            border: '1px solid rgba(52, 211, 153, 0.3)',
                            borderRadius: '14px',
                            padding: '24px',
                            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.8)',
                            color: 'var(--ink-primary)',
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <span className="material-symbols-outlined" style={{ fontSize: '26px', color: '#15803D' }}>edit_calendar</span>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '18px' }}>Edit Workshop Schedule</h3>
                                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>
                                        Reassign bay, date, operating shift slot, and technician for {order.work_order_id}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
                                onClick={() => setIsEditScheduleModalOpen(false)}
                            >
                                <span className="material-symbols-outlined">close</span>
                            </button>
                        </div>

                        <form onSubmit={handleSaveScheduleSubmit}>
                            {/* Bay Selection */}
                            <div style={{ marginBottom: '14px' }}>
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '4px', textTransform: 'uppercase' }}>
                                    Workshop Bay *
                                </label>
                                <select
                                    value={editScheduleForm.bay_id}
                                    onChange={(e) => {
                                        const newBay = e.target.value;
                                        setEditScheduleForm((prev) => ({ ...prev, bay_id: newBay, start_time: '', end_time: '' }));
                                        fetchSlotsForEditSchedule(newBay, editScheduleForm.appointment_date);
                                    }}
                                    style={{
                                        width: '100%',
                                        padding: '10px 12px',
                                        background: 'rgba(0, 0, 0, 0.4)',
                                        border: '1px solid rgba(255, 255, 255, 0.15)',
                                        borderRadius: '8px',
                                        color: 'var(--ink-primary)',
                                    }}
                                    required
                                >
                                    {baysList.map((b) => (
                                        <option key={b.bay_id} value={b.bay_id}>
                                            {b.bay_name || b.bay_id} ({b.opening_time} - {b.closing_time})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Date Selection */}
                            <div style={{ marginBottom: '14px' }}>
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '4px', textTransform: 'uppercase' }}>
                                    Appointment Date *
                                </label>
                                <input
                                    type="date"
                                    value={editScheduleForm.appointment_date}
                                    onChange={(e) => {
                                        const newDate = e.target.value;
                                        setEditScheduleForm((prev) => ({ ...prev, appointment_date: newDate, start_time: '', end_time: '' }));
                                        fetchSlotsForEditSchedule(editScheduleForm.bay_id, newDate);
                                    }}
                                    style={{
                                        width: '100%',
                                        padding: '10px 12px',
                                        background: 'rgba(0, 0, 0, 0.4)',
                                        border: '1px solid rgba(255, 255, 255, 0.15)',
                                        borderRadius: '8px',
                                        color: 'var(--ink-primary)',
                                        fontFamily: 'monospace',
                                    }}
                                    required
                                />
                            </div>

                            {/* Slot Selection */}
                            <div style={{ marginBottom: '14px' }}>
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '6px', textTransform: 'uppercase' }}>
                                    Select Bay Time Slot * {editScheduleForm.start_time && <span style={{ color: '#15803D' }}>({editScheduleForm.start_time} - {editScheduleForm.end_time})</span>}
                                </label>
                                {isSlotsLoading ? (
                                    <div style={{ textAlign: 'center', padding: '12px', color: 'var(--text-muted)', fontSize: '12px' }}>
                                        Loading open slots for selected bay & date...
                                    </div>
                                ) : (
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: '8px', maxHeight: '140px', overflowY: 'auto', padding: '6px', background: 'rgba(0, 0, 0, 0.3)', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
                                        {scheduleSlots.map((slot) => {
                                            const isSelected = editScheduleForm.start_time === slot.start_time && editScheduleForm.end_time === slot.end_time;
                                            return (
                                                <button
                                                    key={slot.slot_id}
                                                    type="button"
                                                    disabled={!slot.is_available && !isSelected}
                                                    onClick={() => {
                                                        if (slot.is_available || isSelected) {
                                                            setEditScheduleForm((prev) => ({
                                                                ...prev,
                                                                start_time: slot.start_time,
                                                                end_time: slot.end_time,
                                                            }));
                                                        }
                                                    }}
                                                    style={{
                                                        padding: '6px 4px',
                                                        borderRadius: '6px',
                                                        border: isSelected ? '1px solid #10b981' : '1px solid rgba(255, 255, 255, 0.1)',
                                                        background: isSelected ? '#10b981' : slot.is_available ? 'rgba(16, 185, 129, 0.1)' : 'rgba(255, 255, 255, 0.04)',
                                                        color: isSelected ? '#FFFFFF' : slot.is_available ? '#15803D' : 'var(--text-muted)',
                                                        fontWeight: isSelected ? 700 : 500,
                                                        cursor: slot.is_available || isSelected ? 'pointer' : 'not-allowed',
                                                        fontSize: '11px',
                                                        fontFamily: 'monospace',
                                                    }}
                                                >
                                                    {slot.start_time} - {slot.end_time}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Assign Technician */}
                            <div style={{ marginBottom: '20px' }}>
                                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '4px', textTransform: 'uppercase' }}>
                                    Assign Technician (Optional)
                                </label>
                                <select
                                    value={editScheduleForm.assigned_staff_id}
                                    onChange={(e) => setEditScheduleForm((prev) => ({ ...prev, assigned_staff_id: e.target.value }))}
                                    style={{
                                        width: '100%',
                                        padding: '10px 12px',
                                        background: 'rgba(0, 0, 0, 0.4)',
                                        border: '1px solid rgba(255, 255, 255, 0.15)',
                                        borderRadius: '8px',
                                        color: 'var(--ink-primary)',
                                    }}
                                >
                                    <option value="">Unassigned</option>
                                    {staffList.map((s) => (
                                        <option key={s.staff_id} value={s.staff_id}>
                                            {s.full_name} ({s.role})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid rgba(255, 255, 255, 0.1)', paddingTop: '16px' }}>
                                <button
                                    type="button"
                                    onClick={handleFreeBaySchedule}
                                    disabled={isSavingSchedule}
                                    style={{
                                        background: 'none',
                                        border: '1px solid rgba(239, 68, 68, 0.4)',
                                        color: '#B91C1C',
                                        padding: '8px 14px',
                                        borderRadius: '6px',
                                        fontSize: '12px',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                    }}
                                    title="Cancel schedule and free bay slot"
                                >
                                    Free Bay / Remove Schedule
                                </button>

                                <div style={{ display: 'flex', gap: '10px' }}>
                                    <button
                                        type="button"
                                        onClick={() => setIsEditScheduleModalOpen(false)}
                                        style={{
                                            background: 'none',
                                            border: '1px solid rgba(255, 255, 255, 0.2)',
                                            color: 'var(--text-muted)',
                                            padding: '8px 16px',
                                            borderRadius: '6px',
                                            fontSize: '12px',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={isSavingSchedule || !editScheduleForm.start_time}
                                        style={{
                                            background: '#10b981',
                                            border: 'none',
                                            color: '#000',
                                            fontWeight: 700,
                                            padding: '8px 18px',
                                            borderRadius: '6px',
                                            fontSize: '12px',
                                            cursor: isSavingSchedule || !editScheduleForm.start_time ? 'not-allowed' : 'pointer',
                                        }}
                                    >
                                        {isSavingSchedule ? 'Saving...' : 'Save Schedule'}
                                    </button>
                                </div>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}