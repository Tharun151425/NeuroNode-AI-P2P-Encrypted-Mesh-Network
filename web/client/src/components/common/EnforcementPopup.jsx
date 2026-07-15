import React from 'react';
import { Shield, Lock, AlertTriangle, Clock, XCircle } from 'lucide-react';
import './EnforcementPopup.css';

/**
 * EnforcementPopup — Shows enforcement state to the user based on their tier.
 * 
 * Tier 1: BLACKLISTED — full red overlay, can't do anything
 * Tier 2: QUARANTINED — red popup, chat locked
 * Tier 3: SLOW CHAT — yellow banner, rate limited
 * Tier 4: WARNING — small yellow badge
 */
export const EnforcementPopup = ({ tier, threatSummary, cooldownRemaining, quarantineUntil, slowChatUntil, onDismiss }) => {
  if (!tier) return null;

  if (tier === 1) {
    // BLACKLISTED — full overlay, can't dismiss
    return (
      <div className="enforcement-overlay enforcement-blacklisted">
        <div className="enforcement-card blacklisted-card">
          <div className="enforcement-icon blacklisted-icon">
            <XCircle size={48} />
          </div>
          <h2>BLACKLISTED</h2>
          <p className="enforcement-subtitle">Threat Actor Identified</p>
          <div className="enforcement-divider" />
          <p className="enforcement-body">{threatSummary}</p>
          <div className="enforcement-footer">
            <Shield size={14} />
            <span>You have been permanently removed from the network.</span>
          </div>
        </div>
      </div>
    );
  }

  if (tier === 2) {
    // QUARANTINED — red popup
    return (
      <div className="enforcement-overlay enforcement-quarantined">
        <div className="enforcement-card quarantined-card">
          <button className="enforcement-dismiss" onClick={onDismiss}>×</button>
          <div className="enforcement-icon quarantined-icon">
            <Lock size={40} />
          </div>
          <h2>ACCOUNT QUARANTINED</h2>
          <p className="enforcement-subtitle">Security Lockdown Active</p>
          <div className="enforcement-divider" />
          <p className="enforcement-body">{threatSummary}</p>
          {quarantineUntil && (
            <div className="enforcement-timer">
              <Clock size={14} />
              <span>Quarantine until: {new Date(quarantineUntil).toLocaleTimeString()}</span>
            </div>
          )}
          <div className="enforcement-footer quarantine-footer">
            <Shield size={14} />
            <span>All chat and file transfers are disabled for your protection.</span>
          </div>
        </div>
      </div>
    );
  }

  if (tier === 3) {
    // SLOW CHAT — yellow banner: you're a contact of a victim
    return (
      <div className="enforcement-banner enforcement-slowchat">
        <button className="enforcement-banner-dismiss" onClick={onDismiss}>×</button>
        <div className="enforcement-banner-header">
          <AlertTriangle size={20} />
          <h3>⏳ SLOW CHAT MODE — CONTACT PROTECTION</h3>
        </div>
        <p className="enforcement-banner-body">
          {threatSummary || 'You were recently in contact with a quarantined user who was under attack. As a precautionary measure, your messaging is temporarily restricted.'}
        </p>
        <div className="enforcement-banner-rules">
          <div className="rule-item">
            <Clock size={12} />
            <span>Others messaging you are limited to <strong>1 message per 30-60 seconds</strong></span>
          </div>
          <div className="rule-item">
            <Shield size={12} />
            <span>File transfers limited to <strong>2 safe files</strong> (.pdf, .png, .jpg, .txt only)</span>
          </div>
          <div className="rule-item">
            <AlertTriangle size={12} />
            <span>Script files (.exe, .bat, .ps1, .js, .py) are <strong>blocked</strong></span>
          </div>
          {cooldownRemaining > 0 && (
            <div className="cooldown-badge">
              ⏳ Next message in: <strong>{cooldownRemaining}s</strong>
            </div>
          )}
        </div>
        <p className="enforcement-banner-reason">
          This restriction exists because an attack was detected on a mutual contact. It protects you from potential lateral spread of the threat. Restrictions will be lifted when the admin clears the incident.
        </p>
        {slowChatUntil && (
          <div className="enforcement-timer-small">
            ℹ️ Restrictions active until admin intervention
          </div>
        )}
      </div>
    );
  }

  if (tier === 4) {
    // WARNING — small dismissible notice
    return (
      <div className="enforcement-notice enforcement-warning">
        <button className="enforcement-notice-dismiss" onClick={onDismiss}>×</button>
        <AlertTriangle size={14} />
        <span>{threatSummary || 'Some of your contacts were recently compromised.'}</span>
      </div>
    );
  }

  return null;
};
