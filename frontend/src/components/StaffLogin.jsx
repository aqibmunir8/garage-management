import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import CarRepairIcon from '@mui/icons-material/CarRepair';
import { useAuth } from '../context/AuthContext';
import './css/StaffLogin.css';
import { API_BASE_URL } from '../config/api';

const DEMO_ACCOUNTS = [
    {
        roleKey: 'admin',
        roleLabel: 'Admin',
        icon: 'admin_panel_settings',
        name: 'Workshop Admin',
        email: 'aqib@gmail.com',
        password: 'admin123',
    },
    {
        roleKey: 'staff',
        roleLabel: 'Technician',
        icon: 'construction',
        name: 'Marcus Vance',
        email: 'marcus@gmail.com',
        password: 'password123',
    },
    {
        roleKey: 'owner',
        roleLabel: 'Car Owner',
        icon: 'directions_car',
        name: 'Kashif Ali',
        email: 'kashinat@gmail.com',
        password: 'password123',
    },
];

export default function StaffLogin() {
    const navigate = useNavigate();
    const { login } = useAuth();
    const [formData, setFormData] = useState({
        email: '',
        password: '',
    });
    const [isLoading, setIsLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState('');

    const handleChange = (e) => {
        const { name, value } = e.target;
        setFormData((prev) => ({
            ...prev,
            [name]: value,
        }));
        if (errorMsg) setErrorMsg('');
    };

    const performLogin = async (emailToUse, passwordToUse) => {
        setIsLoading(true);
        setErrorMsg('');

        try {
            const res = await fetch(`${API_BASE_URL}/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: emailToUse.trim(),
                    password: passwordToUse,
                }),
            });

            let json = null;
            try {
                json = await res.json();
            } catch (_) {
                json = null;
            }

            if (!res.ok || !json?.success) {
                const fallbackMsg = res.status >= 502
                    ? `Authentication server temporarily unavailable (HTTP ${res.status}). Retry in a moment.`
                    : 'Sign-in failed. Check your email address and password.';
                setErrorMsg(json?.error || fallbackMsg);
                setIsLoading(false);
                return;
            }

            login(json.user, json.token);

            const rawRole = (json.user.role || '').toLowerCase();
            if (rawRole === 'admin') {
                navigate('/dashboard', { replace: true });
            } else if (rawRole === 'staff') {
                navigate('/staff/dashboard', { replace: true });
            } else if (rawRole === 'car_owner' || rawRole === 'owner') {
                navigate('/owner/cars', { replace: true });
            } else {
                navigate('/dashboard', { replace: true });
            }
        } catch (err) {
            console.error('Login network error:', err);
            setErrorMsg('Cannot reach the workshop server. Verify the backend is running.');
        } finally {
            setIsLoading(false);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        performLogin(formData.email, formData.password);
    };

    const handleSelectDemoAccount = (acc) => {
        setFormData({
            email: acc.email,
            password: acc.password,
        });
        performLogin(acc.email, acc.password);
    };

    return (
        <div className="login-wrapper">
            <section className="login-showcase" aria-label="Workshop overview">
                <div className="showcase-brand">
                    <div className="showcase-mark" aria-hidden="true">
                        <CarRepairIcon style={{ fontSize: '23px' }} />
                    </div>
                    <span className="showcase-brand-name">Precision Garage</span>
                </div>

                <div className="showcase-hero">
                    <h1 className="showcase-headline">
                        Workshop control, from intake bay to final invoice.
                    </h1>
                    <p className="showcase-copy">
                        Track active work orders, assign service bays, monitor parts batches, and share transparent repair timelines with vehicle owners.
                    </p>

                    <div className="showcase-specs">
                        <div className="spec-cell">
                            <span className="spec-value">Live Bays</span>
                            <span className="spec-label">Intake, diagnosis, repair, and handover tracking</span>
                        </div>
                        <div className="spec-cell">
                            <span className="spec-value">FIFO / LIFO</span>
                            <span className="spec-label">Batch-level parts stock and cost valuation</span>
                        </div>
                        <div className="spec-cell">
                            <span className="spec-value">Tax Invoices</span>
                            <span className="spec-label">Itemized parts, labor hours, and print PDFs</span>
                        </div>
                    </div>
                </div>

                <div className="showcase-foot">
                    <span className="showcase-accent-rule" aria-hidden="true" />
                    <span>Unified portal for admins, technicians, and vehicle owners</span>
                </div>
            </section>

            <main className="login-panel">
                <div className="login-card">
                    <header className="login-header">
                        <h2 className="brand-title">Sign in</h2>
                        <p className="brand-subtitle">Enter your workshop credentials to open your portal.</p>
                    </header>

                    {errorMsg && (
                        <div className="login-error-notice" role="alert">
                            <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '18px' }}>error</span>
                            <span>{errorMsg}</span>
                        </div>
                    )}

                    <form className="login-form" onSubmit={handleSubmit}>
                        <div className="form-group">
                            <label htmlFor="email">Email address</label>
                            <input
                                type="email"
                                id="email"
                                name="email"
                                placeholder="name@precision.garage"
                                value={formData.email}
                                onChange={handleChange}
                                required
                                autoComplete="username"
                            />
                        </div>

                        <div className="form-group">
                            <label htmlFor="password">Password</label>
                            <input
                                type="password"
                                id="password"
                                name="password"
                                placeholder="Enter password"
                                value={formData.password}
                                onChange={handleChange}
                                required
                                autoComplete="current-password"
                            />
                        </div>

                        <button type="submit" className="submit-btn" disabled={isLoading}>
                            <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '18px' }}>
                                {isLoading ? 'hourglass_top' : 'login'}
                            </span>
                            <span>{isLoading ? 'Signing in...' : 'Sign in to workshop'}</span>
                        </button>
                    </form>

                    <div className="demo-inline-section">
                        <div className="demo-inline-heading">
                            <h3 className="demo-inline-title">Demo accounts</h3>
                            <span className="demo-inline-hint">Click to sign in</span>
                        </div>

                        <div className="demo-inline-list">
                            {DEMO_ACCOUNTS.map((acc) => (
                                <button
                                    key={acc.roleKey}
                                    type="button"
                                    className="demo-account-btn"
                                    disabled={isLoading}
                                    onClick={() => handleSelectDemoAccount(acc)}
                                >
                                    <div className="demo-account-left">
                                        <span className={`demo-role-icon role-${acc.roleKey}`} aria-hidden="true">
                                            <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>{acc.icon}</span>
                                        </span>
                                        <span className="demo-account-meta">
                                            <span className="demo-account-name">{acc.name}</span>
                                            <span className="demo-account-email">{acc.email}</span>
                                        </span>
                                    </div>
                                    <span className="demo-role-tag">{acc.roleLabel}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </main>
        </div>
    );
}
