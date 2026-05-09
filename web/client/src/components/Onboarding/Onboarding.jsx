import React, { useState } from 'react';
import { updateProfile } from '../../services/api';
import { Shield, Zap, Users, ChevronRight } from 'lucide-react';
import './Onboarding.css';

const AVATAR_COLORS = [
  '#00F0FF', '#7000FF', '#22c55e', '#f59e0b', '#ef4444',
  '#ec4899', '#8b5cf6', '#06b6d4', '#10b981', '#f97316'
];

export const Onboarding = ({ ip, onComplete }) => {
  const [name, setName] = useState('');
  const [color, setColor] = useState(AVATAR_COLORS[0]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || isSubmitting) return;

    setIsSubmitting(true);
    try {
      await updateProfile(name.trim(), color);
      // Save to localStorage so we don't ask again
      localStorage.setItem('neuronode_name', name.trim());
      localStorage.setItem('neuronode_color', color);
      onComplete({ displayName: name.trim(), avatarColor: color });
    } catch (err) {
      console.error('Profile setup failed:', err);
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

        {/* Identity Form */}
        <form className="onboarding-form" onSubmit={handleSubmit}>
          <label className="form-label">Choose your display name</label>
          <input
            type="text"
            className="input-glass onboarding-input"
            placeholder="Enter your name..."
            value={name}
            onChange={e => setName(e.target.value)}
            maxLength={20}
            autoFocus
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
              {name ? name.charAt(0).toUpperCase() : '?'}
            </div>
            <div className="preview-info">
              <span className="preview-name">{name || 'Your Name'}</span>
              <span className="preview-ip">{ip || 'detecting...'}</span>
            </div>
          </div>

          <button
            type="submit"
            className="btn-start"
            disabled={!name.trim() || isSubmitting}
          >
            {isSubmitting ? 'Setting up...' : 'Enter Network'}
            <ChevronRight size={16} />
          </button>
        </form>

        <p className="onboarding-note">
          Your IP is auto-detected. Others on the same WiFi will see your name.
        </p>
      </div>
    </div>
  );
};
