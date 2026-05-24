import React from 'react';
import './DeviceCard.css';
import { Badge } from '../common/Badge';
import { Laptop, Smartphone, Monitor, Wifi } from 'lucide-react';

export const DeviceCard = ({ device, isActive, onClick, isDiscovered, unreadCount = 0 }) => {
  const isOnline = device.status === 'online' || device.connected;
  const displayName = device.displayName || device.name || device.hostname || device.ip;

  const getIcon = () => {
    const name = (device.hostname || '').toLowerCase();
    if (name.includes('phone') || name.includes('mobile') || name.includes('iphone') || name.includes('android')) return <Smartphone size={18} />;
    if (name.includes('mac') || name.includes('laptop')) return <Laptop size={18} />;
    if (isDiscovered) return <Wifi size={18} />;
    return <Monitor size={18} />;
  };

  return (
    <div
      className={`device-card glass-interactive ${isActive ? 'active' : ''} ${!isOnline ? 'offline' : ''} ${isDiscovered ? 'discovered' : ''}`}
      onClick={onClick}
    >
      <div className="device-card-icon">
        {device.avatarColor && !isDiscovered ? (
          <div className="device-avatar" style={{ background: device.avatarColor }}>
            {displayName.charAt(0).toUpperCase()}
          </div>
        ) : (
          <>
            {getIcon()}
            {isOnline && <span className="status-dot"></span>}
          </>
        )}
      </div>
      <div className="device-card-info">
        <h4 className="device-name text-primary truncate">
          {device.isSelf ? `${displayName} (You)` : displayName}
        </h4>
        <div className="device-meta">
          <span className="device-ip text-mono">{device.ip}</span>
          {device.encrypted && isActive && <Badge variant="encrypt" icon={<span style={{fontSize: 10}}>🔒</span>}>AES-GCM</Badge>}
          {device.isQuarantined && <Badge variant="danger">⚠ Quarantined</Badge>}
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
