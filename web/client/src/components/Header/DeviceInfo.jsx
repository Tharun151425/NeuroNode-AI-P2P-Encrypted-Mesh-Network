import React from 'react';
import './DeviceInfo.css';
import { Badge } from '../common/Badge';
import { Lock } from 'lucide-react';

export const DeviceInfo = ({ device }) => {
  if (!device) return null;

  return (
    <div className="device-info-header glass-panel">
      <div className="header-details">
        <h2 className="header-title">
          {device.displayName || device.name || device.hostname || 'Unknown Node'}
        </h2>
        <div className="header-meta">
          <span className="text-mono text-muted">{device.ip}</span>
          <span className="divider">•</span>
          <span className={device.connected || device.status === 'online' ? 'text-success' : 'text-muted'}>
            {device.connected || device.status === 'online' ? '● Online' : '○ Offline'}
          </span>
          {device.encrypted && (
            <>
              <span className="divider">•</span>
              <Badge variant="encrypt" icon={<Lock size={12} />}>AES-256-GCM Secure</Badge>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
