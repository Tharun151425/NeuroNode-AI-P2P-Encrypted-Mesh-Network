import React from 'react';
import './DeviceCard.css';
import { Badge } from '../common/Badge';
import { Laptop, Smartphone, Monitor } from 'lucide-react';

export const DeviceCard = ({ device, isActive, onClick }) => {
  const isOnline = device.status === 'online' || device.connected;
  
  // Try to guess icon by hostname
  const getIcon = () => {
    const name = (device.hostname || '').toLowerCase();
    if (name.includes('phone') || name.includes('mobile') || name.includes('iphone')) return <Smartphone size={18} />;
    if (name.includes('mac') || name.includes('laptop')) return <Laptop size={18} />;
    return <Monitor size={18} />;
  };

  return (
    <div 
      className={`device-card glass-interactive ${isActive ? 'active' : ''} ${!isOnline ? 'offline' : ''}`}
      onClick={onClick}
    >
      <div className="device-card-icon">
        {getIcon()}
        {isOnline && <span className="status-dot"></span>}
      </div>
      <div className="device-card-info">
        <h4 className="device-name text-primary truncate">
          {device.isSelf ? 'My Device (You)' : (device.name || device.hostname || 'Unknown Device')}
        </h4>
        <div className="device-meta">
          <span className="device-ip text-mono">{device.ip}</span>
          {device.encrypted && isActive && <Badge variant="encrypt" icon={<span style={{fontSize: 10}}>🔒</span>}>AES-GCM</Badge>}
        </div>
      </div>
    </div>
  );
};
