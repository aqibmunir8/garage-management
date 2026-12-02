import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Sidebar from './Sidebar';
import RefreshIcon from '@mui/icons-material/Refresh';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import AddIcon from '@mui/icons-material/Add';
import ConstructionIcon from '@mui/icons-material/Construction';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonth';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import PersonIcon from '@mui/icons-material/Person';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import PrecisionManufacturingIcon from '@mui/icons-material/PrecisionManufacturing';
import DirectionsCarIcon from '@mui/icons-material/DirectionsCar';
import StyledLoading from './StyledLoading';
import { useCurrency } from '../context/CurrencyContext';
import VehicleVisual from './VehicleVisual';
import './css/Dashboard.css';
import { API_BASE_URL } from '../config/api';

const getStatusBadge = (status) => {
    switch (status) {
        case 'received':
            return { label: 'Received', class: 'badge-info', step: 1 };
        case 'scheduled':
            return { label: 'Scheduled', class: 'badge-success', step: 1 };
        case 'diagnosed':
            return { label: 'Diagnosed', class: 'badge-neutral', step: 2 };
        case 'in_progress':
            return { label: 'In progress', class: 'badge-warning', step: 3 };
        case 'ready':
            return { label: 'Ready for pickup', class: 'badge-cyan', step: 4 };
        case 'completed':
            return { label: 'Completed', class: 'badge-success', step: 5 };
        case 'cancelled':
            return { label: 'Cancelled', class: 'badge-error', step: 0 };
        default:
            return { label: status || 'Unknown', class: 'badge-neutral', step: 1 };
    }
};

export default function Dashboard() {
    const navigate = useNavigate();
    const { formatCurrency } = useCurrency();
    const searchInputRef = useRef(null);
    const [currentTime, setCurrentTime] = useState(new Date());
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');

    useEffect(() => {
        const timer = setInterval(() => setCurrentTime(new Date()), 1000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === '/' && document.activeElement !== searchInputRef.current && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
                e.preventDefault();
                searchInputRef.current?.focus();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, []);

    const getWorkshopShift = (date) => {
        const hour = date.getHours();
        if (hour >= 8 && hour < 13) return { name: 'Morning shift', tone: 'shift-morning' };
        if (hour >= 13 && hour < 18) return { name: 'Afternoon shift', tone: 'shift-peak' };
        if (hour >= 18 && hour < 22) return { name: 'Evening handover', tone: 'shift-evening' };
        return { name: 'Night standby', tone: 'shift-night' };
    };

    const currentShift = useMemo(() => getWorkshopShift(currentTime), [currentTime]);

    const [workOrders, setWorkOrders] = useState([]);
    const [todayTasks, setTodayTasks] = useState([]);
    const [lowStockParts, setLowStockParts] = useState([]);
    const [isLoading, setIsLoading] = useState(true);

    const getLocalDateString = (d = new Date()) => {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };

    const todayStr = getLocalDateString(new Date());

    const fetchDashboardData = async () => {
        setIsLoading(true);
        try {
            const [woRes, invRes, schedRes] = await Promise.all([
                fetch(`${API_BASE_URL}/work-orders`),
                fetch(`${API_BASE_URL}/inventory`),
                fetch(`${API_BASE_URL}/schedules`),
            ]);

            if (woRes.ok) {
                const woJson = await woRes.json();
                if (woJson.success && Array.isArray(woJson.data)) {
                    setWorkOrders(woJson.data);
                }
            }

            if (invRes.ok) {
                const invJson = await invRes.json();
                if (invJson.success && Array.isArray(invJson.data)) {
                    const lowStock = invJson.data.filter((item) => {
                        const currentStock = item.stock_quantity !== undefined ? item.stock_quantity : (item.stock !== undefined ? item.stock : 0);
                        const threshold = item.reorder_threshold !== undefined ? item.reorder_threshold : 5;
                        return currentStock <= threshold || item.statusType === 'warning' || item.statusType === 'error';
                    });
                    setLowStockParts(lowStock);
                }
            }

            if (schedRes.ok) {
                const schedJson = await schedRes.json();
                if (schedJson.success && Array.isArray(schedJson.data)) {
                    const todaySched = schedJson.data.filter((t) => {
                        const taskDate = (t.scheduled_date || '').split('T')[0];
                        return taskDate === todayStr;
                    });
                    todaySched.sort((a, b) => (a.start_time || '00:00').localeCompare(b.start_time || '00:00'));
                    setTodayTasks(todaySched);
                }
            }
        } catch (err) {
            console.error('Error fetching dashboard live data:', err);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchDashboardData();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const activeWorkOrders = useMemo(() => {
        return workOrders.filter(
            (wo) => wo.status !== 'completed' && wo.status !== 'cancelled'
        );
    }, [workOrders]);

    const filteredOrders = useMemo(() => {
        const query = searchTerm.toLowerCase();
        return activeWorkOrders.filter((wo) => {
            const matchesSearch =
                (wo.work_order_id || '').toLowerCase().includes(query) ||
                (wo.make || '').toLowerCase().includes(query) ||
                (wo.model || '').toLowerCase().includes(query) ||
                (wo.license_plate || '').toLowerCase().includes(query) ||
                (wo.vin || '').toLowerCase().includes(query) ||
                (wo.owner_name || '').toLowerCase().includes(query) ||
                (wo.assigned_staff_name || '').toLowerCase().includes(query);

            const matchesStatus = statusFilter === 'all' || wo.status === statusFilter;
            return matchesSearch && matchesStatus;
        });
    }, [activeWorkOrders, searchTerm, statusFilter]);

    const inProgressCount = useMemo(() => workOrders.filter((w) => w.status === 'in_progress').length, [workOrders]);
    const receivedCount = useMemo(() => workOrders.filter((w) => w.status === 'received').length, [workOrders]);
    const diagnosedCount = useMemo(() => workOrders.filter((w) => w.status === 'diagnosed').length, [workOrders]);
    const readyCount = useMemo(() => workOrders.filter((w) => w.status === 'ready').length, [workOrders]);
    const completedCount = useMemo(() => workOrders.filter((w) => w.status === 'completed').length, [workOrders]);
    const totalRevenue = useMemo(() => workOrders.reduce(
        (sum, w) => sum + (parseFloat(w.total_cost) || parseFloat(w.estimated_cost) || 0),
        0
    ), [workOrders]);

    return (
        <div className="dashboard-layout">
            <Sidebar
                isOpen={isSidebarOpen}
                onClose={() => setIsSidebarOpen(false)}
            />

            <div className="dashboard-wrapper">
                <header className="top-header">
                    <div className="header-left">
                        <button
                            type="button"
                            className="mobile-menu-btn"
                            onClick={() => setIsSidebarOpen(true)}
                            aria-label="Open navigation menu"
                        >
                            <span className="material-symbols-outlined">menu</span>
                        </button>

                        <div className="search-bar">
                            <SearchIcon className="search-icon" fontSize="small" />
                            <input
                                ref={searchInputRef}
                                type="text"
                                aria-label="Search work orders by VIN, owner, plate, or order ID"
                                placeholder="Search VIN, owner, plate, or order ID..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                            />
                            {searchTerm ? (
                                <button
                                    className="search-clear-btn"
                                    onClick={() => setSearchTerm('')}
                                    aria-label="Clear search"
                                    type="button"
                                >
                                    <CloseIcon style={{ fontSize: '15px' }} />
                                </button>
                            ) : (
                                <span className="search-shortcut-badge">/</span>
                            )}
                        </div>
                    </div>

                    <div className="header-right">
                        <button
                            type="button"
                            className="icon-btn"
                            onClick={fetchDashboardData}
                            aria-label="Refresh workshop data"
                            title="Refresh workshop data"
                        >
                            <RefreshIcon fontSize="small" />
                        </button>

                        <Link to="/intake" className="primary-action-btn" style={{ textDecoration: 'none' }}>
                            <AddIcon fontSize="small" />
                            <span className="btn-text">New intake</span>
                        </Link>
                    </div>
                </header>

                <main className="dashboard-main">
                    <section className="dashboard-title-bar">
                        <div>
                            <h1 className="page-title">Workshop overview</h1>
                            <p className="page-subtitle">Active service bays, vehicle queue, and shop stock at a glance.</p>
                        </div>
                        <div className="dashboard-telemetry-cluster">
                            <div className="telemetry-clock-pill font-mono">
                                <AccessTimeIcon style={{ fontSize: '15px', color: 'var(--accent-signal)' }} />
                                <span>{currentTime.toLocaleTimeString('en-US', { hour12: false })}</span>
                            </div>
                            <div className={`shift-status-pill ${currentShift.tone}`}>
                                <PrecisionManufacturingIcon style={{ fontSize: '15px' }} />
                                <span>{currentShift.name}</span>
                            </div>
                        </div>
                    </section>

                    <div className="dashboard-kpi-grid">
                        <button
                            type="button"
                            className={`kpi-card ${statusFilter === 'in_progress' ? 'kpi-active' : ''}`}
                            onClick={() => setStatusFilter(statusFilter === 'in_progress' ? 'all' : 'in_progress')}
                        >
                            <div className="kpi-header-row">
                                <span className="kpi-label">In active repair</span>
                                <span className="kpi-badge-indicator badge-in-progress">Active</span>
                            </div>
                            <span className="kpi-val text-warning">{inProgressCount}</span>
                        </button>

                        <button
                            type="button"
                            className={`kpi-card ${statusFilter === 'received' ? 'kpi-active' : ''}`}
                            onClick={() => setStatusFilter(statusFilter === 'received' ? 'all' : 'received')}
                        >
                            <div className="kpi-header-row">
                                <span className="kpi-label">Received queue</span>
                                <span className="kpi-badge-indicator badge-received">Intake</span>
                            </div>
                            <span className="kpi-val text-info">{receivedCount}</span>
                        </button>

                        <button
                            type="button"
                            className={`kpi-card ${statusFilter === 'ready' ? 'kpi-active' : ''}`}
                            onClick={() => setStatusFilter(statusFilter === 'ready' ? 'all' : 'ready')}
                        >
                            <div className="kpi-header-row">
                                <span className="kpi-label">Ready for pickup</span>
                                <span className="kpi-badge-indicator badge-ready">Ready</span>
                            </div>
                            <span className="kpi-val text-cyan">{readyCount}</span>
                        </button>

                        <button
                            type="button"
                            className={`kpi-card ${statusFilter === 'completed' ? 'kpi-active' : ''}`}
                            onClick={() => setStatusFilter(statusFilter === 'completed' ? 'all' : 'completed')}
                        >
                            <div className="kpi-header-row">
                                <span className="kpi-label">Completed</span>
                                <span className="kpi-badge-indicator badge-completed">Done</span>
                            </div>
                            <span className="kpi-val text-success">{completedCount}</span>
                        </button>

                        <button type="button" className="kpi-card" onClick={() => navigate('/inventory')}>
                            <div className="kpi-header-row">
                                <span className="kpi-label">Low stock</span>
                                <span className={`kpi-badge-indicator ${lowStockParts.length > 0 ? 'badge-alert' : 'badge-ok'}`}>
                                    {lowStockParts.length > 0 ? 'Alert' : 'Optimal'}
                                </span>
                            </div>
                            <span className={`kpi-val ${lowStockParts.length > 0 ? 'text-error' : 'text-success'}`}>
                                {lowStockParts.length}
                            </span>
                        </button>

                        <button type="button" className="kpi-card" onClick={() => navigate('/invoices')}>
                            <div className="kpi-header-row">
                                <span className="kpi-label">Est. pipeline</span>
                                <span className="kpi-badge-indicator badge-gold">Total</span>
                            </div>
                            <span className="kpi-val font-mono text-yellow">
                                {formatCurrency(totalRevenue)}
                            </span>
                        </button>
                    </div>

                    <div className="bento-grid">
                        <article className="bento-card col-span-12">
                            <div className="card-header">
                                <div className="card-title-group">
                                    <div className="card-icon yellow-glow" aria-hidden="true">
                                        <ConstructionIcon fontSize="small" />
                                    </div>
                                    <div>
                                        <h2 className="card-heading-title">Active work orders</h2>
                                        <p className="card-heading-sub">Vehicles currently checked into workshop bays</p>
                                    </div>
                                </div>

                                <div className="card-header-actions">
                                    <div className="wo-filter-pills">
                                        <button
                                            type="button"
                                            className={`filter-pill-btn ${statusFilter === 'all' ? 'active' : ''}`}
                                            onClick={() => setStatusFilter('all')}
                                        >
                                            All ({activeWorkOrders.length})
                                        </button>
                                        <button
                                            type="button"
                                            className={`filter-pill-btn ${statusFilter === 'in_progress' ? 'active' : ''}`}
                                            onClick={() => setStatusFilter('in_progress')}
                                        >
                                            In progress ({inProgressCount})
                                        </button>
                                        <button
                                            type="button"
                                            className={`filter-pill-btn ${statusFilter === 'received' ? 'active' : ''}`}
                                            onClick={() => setStatusFilter('received')}
                                        >
                                            Received ({receivedCount})
                                        </button>
                                        <button
                                            type="button"
                                            className={`filter-pill-btn ${statusFilter === 'diagnosed' ? 'active' : ''}`}
                                            onClick={() => setStatusFilter('diagnosed')}
                                        >
                                            Diagnosed ({diagnosedCount})
                                        </button>
                                        <button
                                            type="button"
                                            className={`filter-pill-btn ${statusFilter === 'ready' ? 'active' : ''}`}
                                            onClick={() => setStatusFilter('ready')}
                                        >
                                            Ready ({readyCount})
                                        </button>
                                    </div>

                                    <button
                                        type="button"
                                        className="view-all-orders-link"
                                        onClick={() => navigate('/work-orders')}
                                    >
                                        <span>All work orders</span>
                                        <ArrowForwardIcon fontSize="small" />
                                    </button>
                                </div>
                            </div>

                            <div className="dashboard-orders-list">
                                {isLoading ? (
                                    <StyledLoading
                                        variant="card"
                                        size="sm"
                                        message="Loading active work orders..."
                                        subtitle="Fetching current workshop queue"
                                        icon="construction"
                                        badge="Workshop Queue"
                                    />
                                ) : filteredOrders.length === 0 ? (
                                    <div className="empty-dashboard-state">
                                        No active vehicles match this view.{' '}
                                        <Link to="/intake" style={{ color: 'var(--accent-signal)', fontWeight: 600 }}>
                                            Check in a vehicle
                                        </Link>{' '}
                                        to open a new work order.
                                    </div>
                                ) : (
                                    filteredOrders.map((wo) => {
                                        const badge = getStatusBadge(wo.status);
                                        const dateStr = wo.created_at
                                            ? new Date(wo.created_at).toLocaleDateString('en-US', {
                                                  month: 'short',
                                                  day: 'numeric',
                                                  hour: '2-digit',
                                                  minute: '2-digit',
                                              })
                                            : '--';

                                        return (
                                            <div
                                                key={wo.work_order_id}
                                                className="dashboard-order-row"
                                                onClick={() => navigate(`/work-orders/${wo.work_order_id}`)}
                                                style={{ cursor: 'pointer' }}
                                            >
                                                <div className="order-left-info">
                                                    <VehicleVisual
                                                        vehicleType={wo.vehicle_type}
                                                        make={wo.make}
                                                        model={wo.model}
                                                        size="xs"
                                                        showBadge={false}
                                                    />
                                                    <span className="order-id-badge font-mono">{wo.work_order_id}</span>
                                                    <div className="order-vehicle-box">
                                                        <div className="order-vehicle-title">
                                                            {wo.year} {wo.make} {wo.model}
                                                        </div>
                                                        <div className="order-vehicle-meta">
                                                            <span className="meta-inline-item">
                                                                <PersonIcon style={{ fontSize: '13px' }} />
                                                                <span>{wo.owner_name}</span>
                                                            </span>
                                                            <span className="meta-inline-item font-mono">
                                                                <DirectionsCarIcon style={{ fontSize: '13px' }} />
                                                                <span>{wo.license_plate || wo.vin}</span>
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="order-middle-info">
                                                    <div className="stepper-visual" aria-hidden="true">
                                                        <span className={`step-dot ${badge.step >= 1 ? 'fill' : ''}`}></span>
                                                        <span className={`step-dot ${badge.step >= 2 ? 'fill' : ''}`}></span>
                                                        <span className={`step-dot ${badge.step >= 3 ? 'fill' : ''}`}></span>
                                                        <span className={`step-dot ${badge.step >= 4 ? 'fill' : ''}`}></span>
                                                        <span className={`step-dot ${badge.step >= 5 ? 'fill' : ''}`}></span>
                                                    </div>
                                                    <span className={`badge ${badge.class}`}>
                                                        {badge.label}
                                                    </span>
                                                </div>

                                                <div className="order-right-info">
                                                    <div className="tech-tag">
                                                        <PersonIcon fontSize="inherit" />
                                                        <span>{wo.assigned_staff_name || 'Unassigned'}</span>
                                                    </div>
                                                    {wo.bay_assigned && (
                                                        <span className="bay-pill font-mono">{wo.bay_assigned}</span>
                                                    )}
                                                    <span className="cost-val font-mono">
                                                        {formatCurrency(wo.total_cost || wo.estimated_cost || 0)}
                                                    </span>
                                                    <span className="date-sub font-mono">{dateStr}</span>
                                                    <button
                                                        type="button"
                                                        className="arrow-nav-btn"
                                                        aria-label={`Open ${wo.work_order_id}`}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            navigate(`/work-orders/${wo.work_order_id}`);
                                                        }}
                                                    >
                                                        <ArrowForwardIcon fontSize="inherit" />
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </article>

                        <article className="bento-card col-span-6">
                            <div className="card-header">
                                <div className="card-title-group">
                                    <div className="card-icon" aria-hidden="true">
                                        <CalendarMonthIcon fontSize="small" />
                                    </div>
                                    <div>
                                        <h2 className="card-heading-title">Today&apos;s bay schedule</h2>
                                        <p className="card-heading-sub">
                                            {todayTasks.length} {todayTasks.length === 1 ? 'task' : 'tasks'} scheduled for {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="header-link-btn"
                                    onClick={() => navigate('/scheduling')}
                                >
                                    Open schedule
                                </button>
                            </div>

                            <div className="timeline-list">
                                {todayTasks.length === 0 ? (
                                    <div className="empty-widget-state">
                                        No bay tasks scheduled for today.
                                    </div>
                                ) : (
                                    todayTasks.map((t, idx) => (
                                        <div
                                            key={t.task_id || idx}
                                            className={`timeline-item ${idx === 0 ? 'active' : ''}`}
                                            onClick={() => navigate('/scheduling')}
                                            style={{ cursor: 'pointer' }}
                                        >
                                            <span className="timeline-node" aria-hidden="true"></span>
                                            <div className="timeline-content-stack">
                                                <div className="timeline-time-row">
                                                    <span className="timeline-time font-mono">
                                                        {t.start_time || '09:00'} - {t.end_time || '11:00'}
                                                    </span>
                                                    {t.bay_assigned && (
                                                        <span className="bay-tag font-mono">{t.bay_assigned}</span>
                                                    )}
                                                </div>
                                                <h3 className="timeline-title-text">{t.task_title}</h3>
                                                <p className="timeline-sub-text">
                                                    {t.assigned_staff_name ? `Technician: ${t.assigned_staff_name}` : 'Unassigned'}
                                                    {t.make ? ` — ${t.year} ${t.make} ${t.model}` : ''}
                                                </p>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </article>

                        <article className="bento-card col-span-6 alert-card">
                            <div className="card-header">
                                <div className="card-title-group">
                                    <div className="card-icon error-glow" aria-hidden="true">
                                        <WarningAmberIcon fontSize="small" />
                                    </div>
                                    <div>
                                        <h2 className="card-heading-title">Low stock alerts</h2>
                                        <p className="card-heading-sub">Parts at or below reorder threshold</p>
                                    </div>
                                </div>
                                <span className={`badge font-mono ${lowStockParts.length > 0 ? 'badge-error' : 'badge-success'}`}>
                                    {lowStockParts.length} {lowStockParts.length === 1 ? 'item' : 'items'}
                                </span>
                            </div>

                            <div className="stock-list">
                                {lowStockParts.length === 0 ? (
                                    <div className="empty-widget-state" style={{ color: 'var(--status-success)' }}>
                                        All spare parts stock levels are above reorder thresholds.
                                    </div>
                                ) : (
                                    lowStockParts.slice(0, 5).map((part) => {
                                        const currentStock = part.stock_quantity !== undefined ? part.stock_quantity : (part.stock !== undefined ? part.stock : 0);
                                        const partName = part.part_name || part.name || 'Part';
                                        const threshold = part.reorder_threshold !== undefined ? part.reorder_threshold : 5;

                                        return (
                                            <div
                                                key={part.part_id}
                                                className="stock-row"
                                                onClick={() => navigate('/inventory')}
                                                style={{ cursor: 'pointer' }}
                                            >
                                                <div>
                                                    <span className="sku-tag font-mono">SKU {part.sku}</span>
                                                    <p className="stock-name">{partName}</p>
                                                </div>
                                                <div className="stock-count text-error font-mono">
                                                    <strong>{currentStock} left</strong>
                                                    <span className="reorder-sub">Reorder at {threshold}</span>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>

                            <button type="button" className="card-footer-btn" onClick={() => navigate('/inventory')}>
                                Manage inventory & restock
                            </button>
                        </article>
                    </div>
                </main>
            </div>
        </div>
    );
}
