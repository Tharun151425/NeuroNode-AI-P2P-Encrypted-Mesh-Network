import React from 'react';
import './DeviceInfo.css';
import { Badge } from '../common/Badge';
import { Lock, Unplug } from 'lucide-react';
import { disconnectPeer } from '../../services/api';

export const DeviceInfo = ({ device }) => {
  if (!device) return null;

  const handleDisconnect = async () => {
    try {
      await disconnectPeer(device.ip);
    } catch (err) {
      console.error('Failed to disconnect:', err);
    }
  };

  return (
    <div className="device-info-header glass-panel">
      <div className="header-details">
        <h2 className="header-title">
          {device.isSelf ? 'My Device (You)' : (device.name || device.hostname || 'Unknown Node')}
        </h2>
        <div className="header-meta">
          <span className="text-mono text-muted">{device.ip}</span>
          <span className="divider">•</span>
          <span className={device.connected ? 'text-success' : 'text-muted'}>
            {device.connected ? 'Connected' : 'Disconnected'}
          </span>
          {device.encrypted && (
            <>
              <span className="divider">•</span>
              <Badge variant="encrypt" icon={<Lock size={12} />}>AES-256-GCM Secure</Badge>
            </>
          )}
        </div>
      </div>
      
      {device.connected && (
        <button className="btn-disconnect glass-interactive" onClick={handleDisconnect} title="Disconnect">
          <Unplug size={18} />
        </button>
      )}
    </div>
  );
};
