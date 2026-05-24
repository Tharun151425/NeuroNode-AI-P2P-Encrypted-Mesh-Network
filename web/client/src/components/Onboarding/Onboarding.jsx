import React, { useState } from 'react';
import { Shield, Zap, Users, ChevronRight, LogIn } from 'lucide-react';
import './Onboarding.css';

const AVATAR_COLORS = [
  '#00F0FF', '#7000FF', '#22c55e', '#f59e0b', '#ef4444',
  '#ec4899', '#8b5cf6', '#06b6d4', '#10b981', '#f97316'
];

export const Onboarding = ({ mode, error, onRegister, onLogin, onSwitchMode }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [color, setColor] = useState(AVATAR_COLORS[0]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleRegister = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onRegister(username.trim(), color, password);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onLogin(username.trim(), password);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="onboarding-overlay">
      <div className="onboarding-card glass-panel">
        {/* Logo */}
        <div className="onboarding-logo">
          <div className="logo-glow">
            <Shield size={40} />
          </div>
          <h1>NeuroNode</h1>
          <p className="tagline">AI-Secured Local Mesh Network</p>
        </div>

        {/* Features */}
        <div className="onboarding-features">
          <div className="feature">
            <Zap size={16} />
            <span>E2E Encrypted • AES-256-GCM</span>
          </div>
          <div className="feature">
            <Users size={16} />
            <span>Local Only • Zero Cloud</span>
          </div>
        </div>

        {error && (
          <div style={{ color: '#ef4444', fontSize: '13px', textAlign: 'center', padding: '8px', background: 'rgba(239,68,68,0.1)', borderRadius: '8px', marginBottom: '12px' }}>
            {error}
          </div>
        )}

        {mode === 'register' ? (
          <form className="onboarding-form" onSubmit={handleRegister}>
            <label className="form-label">Choose a username</label>
            <input
              type="text"
              className="input-glass onboarding-input"
              placeholder="Username (e.g. tharun)"
              value={username}
              onChange={e => setUsername(e.target.value)}
              maxLength={20}
              autoFocus
            />

            <label className="form-label">Set a password</label>
            <input
              type="password"
              className="input-glass onboarding-input"
              placeholder="Password..."
              value={password}
              onChange={e => setPassword(e.target.value)}
            />

            <label className="form-label">Pick your color</label>
            <div className="color-picker">
              {AVATAR_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  className={`color-swatch ${color === c ? 'active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                />
              ))}
            </div>

            {/* Preview */}
            <div className="preview-row">
              <div className="preview-avatar" style={{ background: color }}>
                {username ? username.charAt(0).toUpperCase() : '?'}
              </div>
              <div className="preview-info">
                <span className="preview-name">{username || 'Your Name'}</span>
              </div>
            </div>

            <button type="submit" className="btn-start" disabled={!username.trim() || !password.trim() || isSubmitting}>
              {isSubmitting ? 'Creating...' : 'Create Account'}
              <ChevronRight size={16} />
            </button>

            <button type="button" className="btn-switch" onClick={onSwitchMode}>
              <LogIn size={14} /> Already have an account? <span className="text-accent">Login</span>
            </button>
          </form>
        ) : (
          <form className="onboarding-form" onSubmit={handleLogin}>
            <label className="form-label">Username</label>
            <input
              type="text"
              className="input-glass onboarding-input"
              placeholder="Your username..."
              value={username}
              onChange={e => setUsername(e.target.value)}
              maxLength={20}
              autoFocus
            />

            <label className="form-label">Password</label>
            <input
              type="password"
              className="input-glass onboarding-input"
              placeholder="Your password..."
              value={password}
              onChange={e => setPassword(e.target.value)}
            />

            <button type="submit" className="btn-start" disabled={!username.trim() || !password.trim() || isSubmitting}>
              {isSubmitting ? 'Logging in...' : 'Login'}
              <LogIn size={16} />
            </button>

            <button type="button" className="btn-switch" onClick={onSwitchMode}>
              New here? <span className="text-accent">Create Account</span>
            </button>
          </form>
        )}

        <p className="onboarding-note">
          Same username + password works from any device on this network.
        </p>
      </div>
    </div>
  );
};
