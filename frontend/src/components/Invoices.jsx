import React, { useState, useEffect } from 'react';
import Sidebar from './Sidebar';
import TaxInvoiceModal from './TaxInvoiceModal';
import VehicleVisual from './VehicleVisual';
import StyledLoading from './StyledLoading';
import './css/Invoices.css';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import SearchIcon from '@mui/icons-material/Search';
import RefreshIcon from '@mui/icons-material/Refresh';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import SettingsIcon from '@mui/icons-material/Settings';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import WorkshopSettingsModal from './WorkshopSettingsModal';
import { API_BASE_URL } from '../config/api';
// Local API URL fallback: 'http://localhost:5000/api'

export default function Invoices() {
    const { user, isOwner, isAdmin } = useAuth();
    const { currency, taxPercentage, formatCurrency } = useCurrency();
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [invoicesList, setInvoicesList] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');

    // Workshop Settings Modal (Admin)
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);

    // Selected Invoice for PDF Modal
    const [selectedInvoice, setSelectedInvoice] = useState(null);
    const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);

    const fetchInvoices = async () => {
        setIsLoading(true);
        try {
            const ownerId = isOwner && user?.owner_id ? user.owner_id : null;
            const url = ownerId
                ? `${API_BASE_URL}/invoices?owner_id=${encodeURIComponent(ownerId)}`
                : `${API_BASE_URL}/invoices`;

            const res = await fetch(url);
            if (res.ok) {
                const json = await res.json();
                if (json.success) {
                    const rawList = Array.isArray(json.data)
                        ? json.data
                        : Array.isArray(json.data?.invoices)
                            ? json.data.invoices
                            : Array.isArray(json.invoices)
                                ? json.invoices
                                : [];
                    const myInvoices = ownerId
                        ? rawList.filter((inv) => inv.owner_id === ownerId)
                        : rawList;
                    setInvoicesList(myInvoices);
                }
            }
        } catch (err) {
            console.error('Error fetching invoices:', err);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchInvoices();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.owner_id, user?.user_id, isOwner, isAdmin]);

    const handleViewPdf = async (inv) => {
        try {
            const res = await fetch(`${API_BASE_URL}/invoices/${encodeURIComponent(inv.invoice_id)}`);
            if (res.ok) {
                const json = await res.json();
                if (json.success && json.data) {
                    setSelectedInvoice(json.data);
                    setIsPdfModalOpen(true);
                    return;
                }
            }
            setSelectedInvoice(inv);
            setIsPdfModalOpen(true);
        } catch (err) {
            setSelectedInvoice(inv);
            setIsPdfModalOpen(true);
        }
    };

    // Update invoice status (Admin only action)
    const handleUpdateStatus = async (invoiceId, newStatus, e) => {
        if (e) e.stopPropagation();
        if (!isAdmin) return;

        try {
            const res = await fetch(`${API_BASE_URL}/invoices/${encodeURIComponent(invoiceId)}/status`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: newStatus }),
            });
            const json = await res.json();
            if (res.ok && json.success) {
                setInvoicesList((prev) =>
                    prev.map((inv) =>
                        inv.invoice_id === invoiceId ? { ...inv, status: newStatus } : inv
                    )
                );
            } else {
                alert(json.error || 'Failed to update invoice status');
            }
        } catch (err) {
            console.error('Error updating status:', err);
        }
    };

    // Filter Invoices
    const filteredInvoices = invoicesList.filter((inv) => {
        const search = searchTerm.toLowerCase();
        const matchesSearch =
            (inv.invoice_id || '').toLowerCase().includes(search) ||
            (inv.work_order_id || '').toLowerCase().includes(search) ||
            (inv.owner_name || '').toLowerCase().includes(search) ||
            `${inv.year || ''} ${inv.make || ''} ${inv.model || ''} ${inv.license_plate || ''}`.toLowerCase().includes(search);

        if (!matchesSearch) return false;

        const invStatus = (inv.status || 'pending').toLowerCase();
        if (statusFilter === 'pending') return invStatus === 'pending';
        if (statusFilter === 'paid') return invStatus === 'paid';
        if (statusFilter === 'overdue') return invStatus === 'overdue';
        return true;
    });

    // Compute Live KPI Stats
    const totalPending = invoicesList
        .filter((inv) => (inv.status || '').toLowerCase() === 'pending')
        .reduce((sum, inv) => sum + parseFloat(inv.total_amount || 0), 0);

    const pendingCount = invoicesList.filter((inv) => (inv.status || '').toLowerCase() === 'pending').length;
    const paidCount = invoicesList.filter((inv) => (inv.status || '').toLowerCase() === 'paid').length;

    const totalCollected = invoicesList
        .filter((inv) => (inv.status || '').toLowerCase() === 'paid')
        .reduce((sum, inv) => sum + parseFloat(inv.total_amount || 0), 0);

    const totalOverdue = invoicesList
        .filter((inv) => (inv.status || '').toLowerCase() === 'overdue')
        .reduce((sum, inv) => sum + parseFloat(inv.total_amount || 0), 0);

    const overdueCount = invoicesList.filter((inv) => (inv.status || '').toLowerCase() === 'overdue').length;

    return (
        <div className="invoices-layout">
            <Sidebar
                isOpen={isSidebarOpen}
                onClose={() => setIsSidebarOpen(false)}
            />

            <div className="invoices-wrapper">
                {/* Top Header Area */}
                <header className="invoices-header">
                    <div className="header-left">
                        <button
                            className="mobile-menu-btn"
                            onClick={() => setIsSidebarOpen(true)}
                            aria-label="Open Navigation Menu"
                        >
                            <span className="material-symbols-outlined">menu</span>
                        </button>
                        <div className="title-group">
                            <h2 className="header-title">
                                {isOwner ? 'My Invoices & Billing Statements' : 'Financial Overview & Tax Invoices'}
                            </h2>
                            <p className="header-subtitle">
                                {isOwner
                                    ? 'Review your official workshop tax invoices, payments, and PDF receipts.'
                                    : `Official billing records, tax calculations (${taxPercentage}% VAT), and printable PDF statements.`}
                            </p>
                        </div>
                    </div>

                    <div className="header-actions">
                        {/* Admin Global Search Bar (Hidden for Owner) */}
                        {!isOwner && (
                            <div className="search-box hide-mobile">
                                <SearchIcon className="search-icon" />
                                <input
                                    type="text"
                                    placeholder="Search Invoice, WO, Owner..."
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                />
                            </div>
                        )}

                        {/* Admin Tax & Currency Configuration Trigger */}
                        {isAdmin && (
                            <button
                                type="button"
                                className="settings-trigger-btn"
                                onClick={() => setIsSettingsOpen(true)}
                                title="Configure workshop tax percentage & currency type"
                            >
                                <SettingsIcon fontSize="small" />
                                <span className="hide-mobile">Tax & Currency</span>
                                <span className="settings-pill-badge">{taxPercentage}% | {currency.code}</span>
                            </button>
                        )}

                        <button className="icon-btn" onClick={fetchInvoices} title="Refresh Invoices">
                            <RefreshIcon fontSize="small" />
                        </button>
                    </div>
                </header>

                {/* Scrollable Main Area */}
                <main className="invoices-main">
                    <div className="content-container">
                        {/* Filters & Stats Bento Layout */}
                        <div className="bento-top-row">
                            {/* Filter By Status Panel */}
                            <div className="filter-card">
                                <h3 className="filter-title">Filter by Status</h3>
                                <div className="radio-group">
                                    <label className="radio-label">
                                        <input
                                            type="radio"
                                            name="status"
                                            value="all"
                                            checked={statusFilter === 'all'}
                                            onChange={() => setStatusFilter('all')}
                                        />
                                        <span>All Invoices ({invoicesList.length})</span>
                                    </label>
                                    <label className="radio-label">
                                        <input
                                            type="radio"
                                            name="status"
                                            value="pending"
                                            checked={statusFilter === 'pending'}
                                            onChange={() => setStatusFilter('pending')}
                                        />
                                        <span className="text-warning-hover">Pending ({pendingCount})</span>
                                    </label>
                                    <label className="radio-label">
                                        <input
                                            type="radio"
                                            name="status"
                                            value="paid"
                                            checked={statusFilter === 'paid'}
                                            onChange={() => setStatusFilter('paid')}
                                        />
                                        <span className="text-success-hover">Paid ({paidCount})</span>
                                    </label>
                                    <label className="radio-label">
                                        <input
                                            type="radio"
                                            name="status"
                                            value="overdue"
                                            checked={statusFilter === 'overdue'}
                                            onChange={() => setStatusFilter('overdue')}
                                        />
                                        <span className="text-error-hover">Overdue ({overdueCount})</span>
                                    </label>
                                </div>
                            </div>

                            {/* KPI Summary Grid */}
                            <div className="kpi-grid">
                                <div className="kpi-card">
                                    <div className="kpi-top">
                                        <span className="kpi-title">
                                            {isOwner ? 'Outstanding / Pending' : 'Total Pending / Outstanding'}
                                        </span>
                                        <AccessTimeIcon className="text-warning" />
                                    </div>
                                    <span className="kpi-value font-mono">{formatCurrency(totalPending)}</span>
                                    <span className="kpi-subtext text-warning font-mono">
                                        {pendingCount} Invoices
                                    </span>
                                </div>

                                <div className="kpi-card">
                                    <div className="kpi-top">
                                        <span className="kpi-title">
                                            {isOwner ? 'Total Settled / Paid' : 'Collected Revenue'}
                                        </span>
                                        <CheckCircleIcon className="text-success" />
                                    </div>
                                    <span className="kpi-value font-mono">{formatCurrency(totalCollected)}</span>
                                    <span className="kpi-subtext text-success font-mono">
                                        Settled Invoices
                                    </span>
                                </div>

                                <div className="kpi-card border-error">
                                    <div className="kpi-top">
                                        <span className="kpi-title">
                                            {isOwner ? 'Overdue Payment' : 'Overdue Invoices'}
                                        </span>
                                        <WarningAmberIcon className="text-error" />
                                    </div>
                                    <span className="kpi-value font-mono">{formatCurrency(totalOverdue)}</span>
                                    <span className="kpi-subtext text-error font-mono font-bold">
                                        {overdueCount} Action Required
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Invoices List Table Card */}
                        <div className="table-card">
                            <div className="table-responsive">
                                <table className="invoices-table">
                                    <thead>
                                        <tr>
                                            <th>Tax Invoice #</th>
                                            <th>Work Order</th>
                                            {!isOwner && <th>Owner / Customer</th>}
                                            <th>Vehicle [Plate]</th>
                                            <th>Subtotal</th>
                                            <th>VAT</th>
                                            <th>TOTAL ({currency.code || currency.symbol})</th>
                                            <th>Date Issued</th>
                                            <th>Status</th>
                                            <th className="text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {isLoading ? (
                                            <tr>
                                                <td colSpan={isOwner ? "9" : "10"} style={{ padding: '36px 16px', background: 'transparent' }}>
                                                    <StyledLoading
                                                        variant="table"
                                                        size="sm"
                                                        message="Loading invoice records..."
                                                        subtitle="Querying tax invoices, line items & payment settlements"
                                                        icon="receipt_long"
                                                        badge="Billing Ledgers"
                                                    />
                                                </td>
                                            </tr>
                                        ) : filteredInvoices.length === 0 ? (
                                            <tr>
                                                <td colSpan={isOwner ? "9" : "10"} style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
                                                    {isOwner
                                                        ? 'No billing invoices found for your account. Once your vehicle service is ready for pickup, official tax invoices will be listed here.'
                                                        : 'No invoices found matching criteria. Invoices are generated automatically in Work Order Details once repairs are ready for pickup.'}
                                                </td>
                                            </tr>
                                        ) : (
                                            filteredInvoices.map((inv) => (
                                                <tr
                                                    key={inv.invoice_id}
                                                    className="table-row"
                                                    style={{ cursor: 'pointer' }}
                                                    onClick={() => handleViewPdf(inv)}
                                                >
                                                    <td className="font-mono inv-id">{inv.invoice_id}</td>
                                                    <td className="font-mono" style={{ color: 'var(--accent-yellow)' }}>
                                                        {inv.work_order_id}
                                                    </td>
                                                    {!isOwner && (
                                                        <td>
                                                            <div className="owner-name font-bold">
                                                                {inv.owner_name} {inv.owner_is_vip && <span style={{ color: 'var(--accent-yellow)' }}>★</span>}
                                                            </div>
                                                            <div className="text-muted font-mono" style={{ fontSize: '11px' }}>{inv.owner_phone}</div>
                                                            {inv.customer_vat && (
                                                                <div
                                                                    className="font-mono"
                                                                    style={{
                                                                        fontSize: '10.5px',
                                                                        color: '#60a5fa',
                                                                        background: 'rgba(96, 165, 250, 0.12)',
                                                                        border: '1px solid rgba(96, 165, 250, 0.25)',
                                                                        borderRadius: '4px',
                                                                        padding: '1px 5px',
                                                                        display: 'inline-block',
                                                                        marginTop: '2px',
                                                                    }}
                                                                    title={`Customer VAT: ${inv.customer_vat}`}
                                                                >
                                                                    VAT: {inv.customer_vat}
                                                                </div>
                                                            )}
                                                        </td>
                                                    )}
                                                    <td>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                            <VehicleVisual
                                                                vehicleType={inv.vehicle_type}
                                                                make={inv.make}
                                                                model={inv.model}
                                                                size="xs"
                                                                showBadge={false}
                                                            />
                                                            <div>
                                                                <div className="vehicle-desc">
                                                                    {inv.year} {inv.make} {inv.model}
                                                                </div>
                                                                <div className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                                                    🚗 {inv.license_plate}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="font-mono">{formatCurrency(inv.subtotal)}</td>
                                                    <td className="font-mono">
                                                        <div style={{ fontWeight: 600 }}>{formatCurrency(inv.tax_amount)}</div>
                                                        <span
                                                            className="inv-vat-rate-tag"
                                                            style={{
                                                                display: 'inline-block',
                                                                fontSize: '10px',
                                                                padding: '1px 6px',
                                                                borderRadius: '4px',
                                                                marginTop: '3px',
                                                                background: (inv.status || '').toLowerCase() === 'paid'
                                                                    ? 'rgba(16, 185, 129, 0.14)'
                                                                    : parseFloat(inv.tax_percentage) !== parseFloat(taxPercentage)
                                                                        ? 'rgba(255, 216, 95, 0.16)'
                                                                        : 'rgba(255, 255, 255, 0.05)',
                                                                color: (inv.status || '').toLowerCase() === 'paid'
                                                                    ? '#10b981'
                                                                    : parseFloat(inv.tax_percentage) !== parseFloat(taxPercentage)
                                                                        ? 'var(--accent-yellow)'
                                                                        : 'var(--text-muted)',
                                                                fontWeight: 700,
                                                                border: (inv.status || '').toLowerCase() === 'paid'
                                                                    ? '1px solid rgba(16, 185, 129, 0.35)'
                                                                    : parseFloat(inv.tax_percentage) !== parseFloat(taxPercentage)
                                                                        ? '1px solid rgba(255, 216, 95, 0.35)'
                                                                        : '1px solid rgba(255, 255, 255, 0.08)',
                                                            }}
                                                            title={(inv.status || '').toLowerCase() === 'paid'
                                                                ? `Settled Invoice: ${parseFloat(inv.tax_percentage !== undefined && inv.tax_percentage !== null ? inv.tax_percentage : taxPercentage)}% VAT permanently locked`
                                                                : `VAT rate: ${inv.tax_percentage || taxPercentage}%`
                                                            }
                                                        >
                                                            {(inv.status || '').toLowerCase() === 'paid' && <span style={{ marginRight: '3px' }}>🔒</span>}
                                                            {parseFloat(inv.tax_percentage !== undefined && inv.tax_percentage !== null ? inv.tax_percentage : taxPercentage)}% VAT
                                                        </span>
                                                    </td>
                                                    <td className="font-mono amount-text" style={{ color: 'var(--accent-yellow)', fontWeight: 800 }}>
                                                        {formatCurrency(inv.total_amount)}
                                                    </td>
                                                    <td className="text-muted font-mono">{inv.date_issued}</td>
                                                    <td onClick={(e) => e.stopPropagation()}>
                                                        {isAdmin ? (
                                                            /* Admin: Interactive Status Dropdown */
                                                            <select
                                                                className={`status-dropdown-select status-${(inv.status || 'pending').toLowerCase()}`}
                                                                value={(inv.status || 'pending').toLowerCase()}
                                                                onChange={(e) => handleUpdateStatus(inv.invoice_id, e.target.value, e)}
                                                                title="Admin: Change invoice payment status"
                                                            >
                                                                <option value="pending">● PENDING</option>
                                                                <option value="paid">● PAID</option>
                                                                <option value="overdue">● OVERDUE</option>
                                                                <option value="cancelled">● CANCELLED</option>
                                                            </select>
                                                        ) : (
                                                            /* Owner: Read-Only Status Badge */
                                                            <span className={`status-pill pill-${(inv.status || 'pending').toLowerCase()}`}>
                                                                ● {(inv.status || 'pending').toUpperCase()}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="text-right">
                                                        <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                                                            {isAdmin && inv.status !== 'paid' && (
                                                                <button
                                                                    type="button"
                                                                    className="action-icon-btn"
                                                                    style={{ color: 'var(--status-success)', borderColor: 'rgba(16, 185, 129, 0.3)' }}
                                                                    title="Mark as Paid"
                                                                    onClick={(e) => handleUpdateStatus(inv.invoice_id, 'paid', e)}
                                                                >
                                                                    <CheckCircleIcon fontSize="small" />
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                className="action-icon-btn"
                                                                title="View & Print Official Tax Invoice PDF"
                                                                onClick={() => handleViewPdf(inv)}
                                                            >
                                                                <PictureAsPdfIcon fontSize="small" />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {/* Table Pagination Footer */}
                            <div className="table-pagination">
                                <span className="pagination-info">
                                    Showing {filteredInvoices.length} of {invoicesList.length} total invoices
                                </span>
                            </div>
                        </div>
                    </div>
                </main>
            </div>

            {/* Official Tax Invoice PDF Modal */}
            {isPdfModalOpen && selectedInvoice && (
                <TaxInvoiceModal
                    invoice={selectedInvoice}
                    onClose={() => setIsPdfModalOpen(false)}
                    onInvoiceUpdated={(updated) => {
                        setSelectedInvoice(updated);
                        setInvoicesList((prev) =>
                            prev.map((inv) =>
                                (inv.invoice_id === updated.invoice_id || inv.work_order_id === updated.work_order_id)
                                    ? { ...inv, ...updated }
                                    : inv
                            )
                        );
                        fetchInvoices();
                    }}
                />
            )}

            {/* Admin Workshop Billing & Currency Settings Modal */}
            <WorkshopSettingsModal
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                onSaved={() => {
                    fetchInvoices();
                }}
            />
        </div>
    );
}