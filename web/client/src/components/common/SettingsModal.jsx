import React, { useState } from 'react';
import { X, Save, Key, Palette, User, RotateCcw } from 'lucide-react';
import { updateProfile, changePassword } from '../../services/api';
import { reRegisterSocket } from '../../hooks/useSocket';
import './SettingsModal.css';

const AVATAR_COLORS = [
  '#00F0FF', '#7000FF', '#22c55e', '#f59e0b', '#ef4444',
  '#ec4899', '#8b5cf6', '#06b6d4', '#10b981', '#f97316'
];

export const SettingsModal = ({ onClose, currentName, currentColor, onProfileUpdated }) => {
  const [activeTab, setActiveTab] = useState('profile');
  const [displayName, setDisplayName] = useState(currentName || '');
  const [avatarColor, setAvatarColor] = useState(currentColor || AVATAR_COLORS[0]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSaving(true);
    setMessage(null);
    try {
      await updateProfile(displayName.trim(), avatarColor);
      // Update localStorage
      localStorage.setItem('neuronode_name', displayName.trim());
      localStorage.setItem('neuronode_color', avatarColor);
      if (onProfileUpdated) onProfileUpdated(displayName.trim(), avatarColor);
      // Re-register socket so the new name shows in real-time
      try {
        localStorage.setItem('neuronode_name', displayName.trim());
        localStorage.setItem('neuronode_color', avatarColor);
        reRegisterSocket();
      } catch(e) { /* ignore */ }
      setMessage({ type: 'success', text: 'Profile updated!' });
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to update profile' });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!currentPassword || !newPassword) return;
    if (newPassword !== confirmPassword) {
      setMessage({ type: 'error', text: 'New passwords do not match' });
      return;
    }
    if (newPassword.length < 3) {
      setMessage({ type: 'error', text: 'Password must be at least 3 characters' });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await changePassword(currentPassword, newPassword);
      setMessage({ type: 'success', text: 'Password changed successfully!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to change password' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="settings-modal glass-panel">
        <div className="settings-header">
          <h2>Settings</h2>
          <button className="btn-icon" onClick={onClose}><X size={18} /></button>
        </div>

        {/* Tab navigation */}
        <div className="settings-tabs">
          <button
            className={`settings-tab ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => { setActiveTab('profile'); setMessage(null); }}
          >
            <User size={14} /> Profile
          </button>
          <button
            className={`settings-tab ${activeTab === 'password' ? 'active' : ''}`}
            onClick={() => { setActiveTab('password'); setMessage(null); }}
          >
            <Key size={14} /> Password
          </button>
        </div>

        {/* Feedback message */}
        {message && (
          <div className={`settings-message ${message.type}`}>
            {message.text}
          </div>
        )}

        {/* Profile tab */}
        {activeTab === 'profile' && (
          <form className="settings-form" onSubmit={handleSaveProfile}>
            <label className="form-label">Display Name</label>
            <input
              type="text"
              className="input-glass"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={20}
              placeholder="Your name..."
              autoFocus
            />

            <label className="form-label"><Palette size={12} /> Avatar Color</label>
            <div className="color-picker">
              {AVATAR_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  className={`color-swatch ${avatarColor === c ? 'active' : ''}`}
                  style={{ background: c }}
                  onClick={() => setAvatarColor(c)}
                />
              ))}
            </div>

            {/* Preview */}
            <div className="settings-preview">
              <div className="preview-avatar" style={{ background: avatarColor }}>
                {displayName ? displayName.charAt(0).toUpperCase() : '?'}
              </div>
              <span className="preview-name">{displayName || 'Your Name'}</span>
            </div>

            <button type="submit" className="btn-primary" disabled={!displayName.trim() || saving}>
              <Save size={14} /> {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <div className="settings-btn-row">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setDisplayName(currentName || '');
                  setAvatarColor(currentColor || AVATAR_COLORS[0]);
                  setMessage(null);
                }}
                disabled={saving}
              >
                <RotateCcw size={14} /> Reset
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={onClose}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Password tab */}
        {activeTab === 'password' && (
          <form className="settings-form" onSubmit={handleChangePassword}>
            <label className="form-label">Current Password</label>
            <input
              type="password"
              className="input-glass"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password..."
              autoFocus
            />

            <label className="form-label">New Password</label>
            <input
              type="password"
              className="input-glass"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password..."
            />

            <label className="form-label">Confirm New Password</label>
            <input
              type="password"
              className="input-glass"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password..."
            />

            <button type="submit" className="btn-primary" disabled={!currentPassword || !newPassword || !confirmPassword || saving}>
              <Key size={14} /> {saving ? 'Changing...' : 'Change Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
