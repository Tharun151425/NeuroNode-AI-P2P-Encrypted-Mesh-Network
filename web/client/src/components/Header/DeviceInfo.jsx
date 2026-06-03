import React from 'react';
import './DeviceInfo.css';
import { Badge } from '../common/Badge';
import { Lock, AlertTriangle, Shield } from 'lucide-react';

export const DeviceInfo = ({ device }) => {
  if (!device) return null;

  const isBlacklisted = device.blacklisted;
  const isQuarantined = device.isQuarantined;
  const blastTier = device.blastRadiusTier;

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
          {isBlacklisted && (
            <>
              <span className="divider">•</span>
              <span style={{ color: '#ef4444', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 4 }}>
                <Shield size={12} /> ☠ BLACKLISTED
              </span>
            </>
          )}
          {isQuarantined && !isBlacklisted && (
            <>
              <span className="divider">•</span>
              <span style={{ color: '#ef4444', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 4 }}>
                <Lock size={12} /> 🔒 QUARANTINED
              </span>
            </>
          )}
          {blastTier === 3 && !isQuarantined && !isBlacklisted && (
            <>
              <span className="divider">•</span>
              <span style={{ color: '#f59e0b', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 4 }}>
                <AlertTriangle size={12} /> ⚠ SLOW CHAT
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

