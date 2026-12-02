import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import CarRepairIcon from '@mui/icons-material/CarRepair';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import './css/Sidebar.css';

const getInitials = (name) => {
    if (!name) return 'U';
    const parts = name.trim().split(' ');
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const formatRoleLabel = (role) => {
    if (role === 'admin') return 'Admin';
    if (role === 'staff') return 'Staff';
    if (role === 'owner' || role === 'car_owner') return 'Owner';
    return role || 'User';
};

export default function Sidebar({ isOpen, onClose }) {
    const navigate = useNavigate();
    const { user, role, isAdmin, isStaff, isOwner, logout } = useAuth();
    const { openSettingsModal } = useCurrency();

    const handleLogout = () => {
        logout();
        navigate('/login');
    };

    const roleTitle = isAdmin
        ? 'Workshop administration'
        : isStaff
        ? 'Technician bay hub'
        : isOwner
        ? 'Vehicle owner portal'
        : 'Service portal';

    const roleBadgeClass = isAdmin
        ? 'role-admin'
        : isStaff
        ? 'role-staff'
        : 'role-owner';

    const renderNavItem = (to, icon, label, shortcut = null, end = false, extraClass = '') => (
        <NavLink
            to={to}
            end={end}
            className={({ isActive }) => `nav-item ${extraClass} ${isActive ? 'active' : ''}`.trim()}
            onClick={() => {
                if (onClose) onClose();
            }}
        >
            <span className="material-symbols-outlined" aria-hidden="true">{icon}</span>
            <span className="nav-label">{label}</span>
            {shortcut && <span className="nav-shortcut-tag">{shortcut}</span>}
        </NavLink>
    );

    return (
        <>
            {isOpen && <div className="sidebar-backdrop" onClick={onClose} aria-hidden="true" />}

            <nav className={`sidebar-nav ${isOpen ? 'is-open' : ''}`} aria-label="Primary">
                <div className="sidebar-brand">
                    <div className="brand-logo-icon" aria-hidden="true">
                        <CarRepairIcon style={{ fontSize: '22px' }} />
                    </div>
                    <div className="brand-text-group">
                        <span className="brand-name">Precision Garage</span>
                        <p className="brand-role">{roleTitle}</p>
                    </div>
                </div>

                <div className="sidebar-menu">
                    {isAdmin && (
                        <>
                            {renderNavItem('/dashboard', 'dashboard', 'Dashboard', 'D', true)}
                            {renderNavItem('/staff/dashboard', 'engineering', 'Staff Hub', null, true)}
                            {renderNavItem('/work-orders', 'build', 'Work Orders', 'W')}
                            {renderNavItem('/invoices', 'receipt_long', 'Invoices', null, true)}
                            {renderNavItem('/inventory', 'inventory_2', 'Inventory', 'I', true)}
                            {renderNavItem('/scheduling', 'calendar_month', 'Scheduling', 'S', true)}
                            {renderNavItem('/owners', 'group', 'Owners Directory', null, true)}
                            {renderNavItem('/owner/cars', 'directions_car', "Owner's Cars", null, true)}
                            {renderNavItem('/staff', 'badge', 'Staff Directory', null, true)}
                            {renderNavItem('/audit-log', 'assessment', 'Audit Log', null, true)}
                            {renderNavItem('/users', 'admin_panel_settings', 'Users & Roles', null, true)}
                            {renderNavItem('/ai-reports', 'auto_awesome', 'AI Reports & Chat', 'AI', true, 'nav-item-highlight')}
                            <button
                                type="button"
                                className="nav-item nav-item-btn"
                                onClick={() => {
                                    if (onClose) onClose();
                                    openSettingsModal();
                                }}
                                title="Configure workshop tax rate and currency"
                            >
                                <span className="material-symbols-outlined" aria-hidden="true">settings</span>
                                <span className="nav-label">Workshop Settings</span>
                            </button>
                        </>
                    )}

                    {isStaff && (
                        <>
                            {renderNavItem('/staff/dashboard', 'engineering', 'Staff Dashboard', 'D', true)}
                            {renderNavItem('/staff/schedules', 'calendar_month', 'Workshop Schedules', null, true)}
                            {renderNavItem('/inventory', 'inventory_2', 'Inventory Parts', 'I', true)}
                        </>
                    )}

                    {isOwner && (
                        <>
                            {renderNavItem('/owner/cars', 'directions_car', 'My Garage', null, true)}
                            {renderNavItem('/owner/cars?book=true', 'calendar_month', 'Book Appointment', 'B', false, 'nav-item-book')}
                            {renderNavItem('/invoices', 'receipt_long', 'Invoices & Billing', null, true)}
                            {renderNavItem('/ai-reports', 'auto_awesome', 'AI Car Advisor', 'AI', true, 'nav-item-highlight')}
                        </>
                    )}

                    {!user && (
                        <>
                            {renderNavItem('/login', 'login', 'Sign In', null, true)}
                        </>
                    )}
                </div>

                <div className="sidebar-footer">
                    {(isAdmin || isStaff) && (
                        <NavLink to="/intake" end className="sidebar-intake-btn" title="Intake new vehicle into workshop">
                            <span className="material-symbols-outlined" aria-hidden="true">add_circle</span>
                            <span>New Intake</span>
                            <span className="intake-key-badge">N</span>
                        </NavLink>
                    )}
                    {isOwner && (
                        <NavLink to="/owner/cars?book=true" className="sidebar-intake-btn book-variant" title="Book a workshop appointment">
                            <span className="material-symbols-outlined" aria-hidden="true">calendar_month</span>
                            <span>Book Service</span>
                            <span className="intake-key-badge">B</span>
                        </NavLink>
                    )}

                    {user && (
                        <div className="sidebar-user-card">
                            <div className="sidebar-user-main">
                                <div className={`sidebar-avatar-ring ${roleBadgeClass}`} aria-hidden="true">
                                    <span>{getInitials(user.full_name || user.email)}</span>
                                </div>
                                <div className="sidebar-user-details">
                                    <span className="sidebar-user-name" title={user.full_name || user.email}>
                                        {user.full_name || 'Active User'}
                                    </span>
                                    <div className="sidebar-user-subrow">
                                        <span className="sidebar-user-email" title={user.email}>
                                            {user.email}
                                        </span>
                                        <span className={`sidebar-role-pill ${roleBadgeClass}`}>
                                            {formatRoleLabel(role)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    <button type="button" className="logout-btn-action" onClick={handleLogout}>
                        <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '18px' }}>logout</span>
                        <span>{user ? 'Sign Out' : 'Return to Login'}</span>
                    </button>
                </div>
            </nav>
        </>
    );
}
