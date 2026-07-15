import React, { useRef, useEffect } from 'react';
import './ChatWindow.css';
import { MessageBubble } from './MessageBubble';
import { EmptyState } from '../common/EmptyState';
import { Spinner } from '../common/Spinner';
import { ShieldAlert, Lock, Clock, AlertTriangle, Shield } from 'lucide-react';

export const ChatWindow = ({ messages, transfers, activeIp, isLoading, activeDevice, enforcement }) => {
  const endRef = useRef(null);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (endRef.current) {
      endRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  if (!activeIp) {
    return (
      <div className="chat-window empty">
        <EmptyState 
          icon={<ShieldAlert size={48} />}
          title="No Node Selected"
          description="Select a node from the Active Mesh to establish a secure E2E connection."
        />
      </div>
    );
  }

  if (isLoading && messages.length === 0) {
    return (
      <div className="chat-window loading">
        <Spinner size={32} className="text-accent" />
      </div>
    );
  }

  // ─── ENFORCEMENT: If the remote user is QUARANTINED (victim) ─────────────
  // Nobody can message them — show a big, prominent blockout banner
  if (activeDevice?.isQuarantined) {
    const attackInfo = activeDevice.quarantineReason || activeDevice.threatSummary || 'a detected cyber attack';
    const userName = activeDevice.displayName || activeDevice.ip;
    return (
      <div className="chat-window empty">
        <div className="quarantine-lockout glass-panel">
          <div className="lockout-icon-ring">
            <Lock size={48} className="text-danger" />
          </div>
          <h2 className="text-danger">🚫 QUARANTINED — COMMUNICATION BLOCKED</h2>
          <div className="lockout-divider" />
          <p className="lockout-main">
            You <strong>cannot talk to {userName}</strong> because they are currently under a cyber attack.
          </p>
          <div className="lockout-details glass-panel">
            <div className="lockout-detail-row">
              <AlertTriangle size={14} className="text-danger" />
              <span><strong>Reason:</strong> {attackInfo}</span>
            </div>
            <div className="lockout-detail-row">
              <Shield size={14} className="text-warning" />
              <span><strong>Status:</strong> All incoming and outgoing messages are blocked to prevent lateral attack spread</span>
            </div>
            <div className="lockout-detail-row">
              <Clock size={14} className="text-muted" />
              <span><strong>Availability:</strong> {userName} will be available after the admin lifts the quarantine</span>
            </div>
          </div>
          {activeDevice.threatSummary && (
            <div className="lockout-threat-report">
              <span className="lockout-threat-label">🤖 AI Threat Assessment</span>
              <p>{activeDevice.threatSummary}</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ─── ENFORCEMENT: If the remote user is BLACKLISTED ──────────────────────
  if (activeDevice?.blacklisted) {
    return (
      <div className="chat-window empty">
        <div className="quarantine-lockout glass-panel blacklisted-lockout">
          <div className="lockout-icon-ring blacklisted-ring">
            <ShieldAlert size={48} className="text-danger" />
          </div>
          <h2 className="text-danger">☠ BLACKLISTED — THREAT ACTOR</h2>
          <div className="lockout-divider" />
          <p className="lockout-main">
            <strong>{activeDevice.displayName || activeDevice.ip}</strong> has been identified as a threat actor and permanently removed from the network.
          </p>
          {activeDevice.threatSummary && (
            <div className="lockout-threat-report">
              <span className="lockout-threat-label">🤖 AI Threat Assessment</span>
              <p>{activeDevice.threatSummary}</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ─── ENFORCEMENT: If the remote user has SLOW CHAT (friend of victim) ────
  // Others CAN talk to them, but with a prominent notice about rate limiting
  const isTargetSlowChat = activeDevice?.blastRadiusTier === 3 && activeDevice?.slowChatUntil && new Date(activeDevice.slowChatUntil) > new Date();

  // ─── ENFORCEMENT: If WE are quarantined ──────────────────────────────────
  if (enforcement?.tier === 2 || enforcement?.isQuarantined) {
    return (
      <div className="chat-window empty">
        <div className="quarantine-lockout glass-panel">
          <div className="lockout-icon-ring">
            <Lock size={48} className="text-danger" />
          </div>
          <h2 className="text-danger">SYSTEM LOCKED</h2>
          <div className="lockout-divider" />
          <p className="lockout-main">
            Your account has been quarantined by the automated security system.
          </p>
          <p className="quarantine-reason">
            All communication is disabled while we mitigate the active threat.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="chat-window scrollbar-hide">
      {/* Slow Chat banner for friends of victim */}
      {isTargetSlowChat && (
        <div className="slowchat-target-banner">
          <div className="slowchat-banner-header">
            <Clock size={18} />
            <h3>⏳ SLOW CHAT ACTIVE</h3>
          </div>
          <p>
            <strong>{activeDevice.displayName || activeDevice.ip}</strong> was in contact with a quarantined victim during a recent attack.
            As a security precaution:
          </p>
          <div className="slowchat-rules">
            <div className="slowchat-rule">
              <Clock size={12} />
              <span>Messages rate-limited to <strong>1 per 30-60 seconds</strong></span>
            </div>
            <div className="slowchat-rule">
              <Shield size={12} />
              <span>File transfers limited to <strong>safe files only</strong> (max 2)</span>
            </div>
            <div className="slowchat-rule">
              <AlertTriangle size={12} />
              <span>Script files (.exe, .bat, .js, .py) are <strong>blocked</strong></span>
            </div>
          </div>
          {activeDevice.threatSummary && (
            <p className="slowchat-reason">{activeDevice.threatSummary}</p>
          )}
        </div>
      )}

      {messages.length === 0 ? (
        <EmptyState 
          icon={<ShieldAlert size={48} />}
          title="Secure Channel Established"
          description="Messages are E2E encrypted with AES-256-GCM. Keys are ephemeral and never stored."
        />
      ) : (
        <div className="messages-list">
          {messages.map(msg => (
            <MessageBubble 
              key={msg.id} 
              message={msg} 
              transfers={transfers}
              activeIp={activeIp}
            />
          ))}
          <div ref={endRef} />
        </div>
      )}
    </div>
  );
};
