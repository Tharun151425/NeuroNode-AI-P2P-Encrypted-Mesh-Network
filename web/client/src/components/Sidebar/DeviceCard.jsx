import React from 'react';
import './DeviceCard.css';
import { Badge } from '../common/Badge';
import { Laptop, Smartphone, Monitor, Wifi } from 'lucide-react';

export const DeviceCard = ({ device, isActive, onClick, isDiscovered, unreadCount = 0 }) => {
  const isOnline = device.status === 'online' || device.connected;
  const isBlacklisted = device.blacklisted || device.status === 'blacklisted';
  const isQuarantined = device.isQuarantined;
  const isSlowChat = device.blastRadiusTier === 3;
  const displayName = device.displayName || device.name || device.hostname || device.ip;

  const getIcon = () => {
    const name = (device.hostname || '').toLowerCase();
    if (name.includes('phone') || name.includes('mobile') || name.includes('iphone') || name.includes('android')) return <Smartphone size={18} />;
    if (name.includes('mac') || name.includes('laptop')) return <Laptop size={18} />;
    if (isDiscovered) return <Wifi size={18} />;
    return <Monitor size={18} />;
  };

  // Get enforcement emoji overlay
  const getEnforcementEmoji = () => {
    if (isBlacklisted) return '☠️';
    if (isQuarantined) return '🔒';
    if (isSlowChat) return '⚠️';
    return null;
  };

  const enforcementEmoji = getEnforcementEmoji();
  const hasEnforcement = isBlacklisted || isQuarantined || isSlowChat;

  return (
    <div
      className={`device-card glass-interactive ${isActive ? 'active' : ''} ${!isOnline && !isBlacklisted ? 'offline' : ''} ${isDiscovered ? 'discovered' : ''} ${isBlacklisted ? 'blacklisted' : ''} ${isQuarantined ? 'quarantined' : ''} ${isSlowChat ? 'slow-chat' : ''}`}
      onClick={onClick}
    >
      <div className="device-card-icon">
        {device.avatarColor && !isDiscovered ? (
          <div className={`device-avatar ${hasEnforcement ? 'enforcement-avatar' : ''}`} style={{ background: isBlacklisted ? '#1a0000' : isQuarantined ? '#7f1d1d' : device.avatarColor }}>
            {enforcementEmoji || displayName.charAt(0).toUpperCase()}
          </div>
        ) : (
          <>
            {getIcon()}
            {isOnline && !hasEnforcement && <span className="status-dot"></span>}
          </>
        )}
        {hasEnforcement && !device.avatarColor && (
          <span className="enforcement-emoji-overlay">{enforcementEmoji}</span>
        )}
      </div>
      <div className="device-card-info">
        <h4 className={`device-name truncate ${isBlacklisted ? 'text-danger' : isQuarantined ? 'text-danger' : isSlowChat ? 'text-warning-subtle' : 'text-primary'}`}>
          {device.isSelf ? `${displayName} (You)` : displayName}
        </h4>
        <div className="device-meta">
          <span className="device-ip text-mono">{device.ip}</span>
          {device.encrypted && isActive && <Badge variant="encrypt" icon={<span style={{fontSize: 10}}>🔒</span>}>AES-GCM</Badge>}
          {isBlacklisted && <Badge variant="danger">☠️ Blacklisted</Badge>}
          {isQuarantined && !isBlacklisted && <Badge variant="danger">🔒 Quarantined</Badge>}
          {isSlowChat && <Badge variant="warning">⚠️ Slow Chat</Badge>}
          {isDiscovered && <span className="discovered-tag">LAN Device</span>}
        </div>
      </div>
      {/* Unread message badge */}
      {unreadCount > 0 && (
        <div className="unread-badge">
          {unreadCount > 99 ? '99+' : unreadCount}
        </div>
      )}
    </div>
  );
};
