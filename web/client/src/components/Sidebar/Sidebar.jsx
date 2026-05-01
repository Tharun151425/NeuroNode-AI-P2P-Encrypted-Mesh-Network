import React from 'react';
import { DeviceCard } from './DeviceCard';
import './Sidebar.css';
import { Activity, ShieldCheck } from 'lucide-react';

export const Sidebar = ({ 
  onlineDevices, 
  offlineDevices, 
  activeIp, 
  onSelectDevice, 
  isLoading 
}) => {
  return (
    <div className="sidebar glass-panel">
      <div className="sidebar-header">
        <div className="logo-container">
          <Activity className="logo-icon" size={24} />
          <h2>NeuroNode</h2>
        </div>
      </div>
      
      <div className="sidebar-content scrollbar-hide">
        {isLoading ? (
          <div className="sidebar-loading animate-shimmer"></div>
        ) : (
          <>
            <div className="device-section">
              <h3 className="section-title text-success">
                <span className="dot bg-success"></span> Active Mesh
              </h3>
              <div className="device-list">
                {onlineDevices.length === 0 ? (
                  <div className="empty-section">No active nodes</div>
                ) : (
                  onlineDevices.map(device => (
                    <DeviceCard 
                      key={device.ip} 
                      device={device} 
                      isActive={activeIp === device.ip}
                      onClick={() => onSelectDevice(device.ip)}
                    />
                  ))
                )}
              </div>
            </div>

            {offlineDevices.length > 0 && (
              <div className="device-section mt-4">
                <h3 className="section-title text-muted">
                  <span className="dot bg-muted"></span> Offline
                </h3>
                <div className="device-list">
                  {offlineDevices.map(device => (
                    <DeviceCard 
                      key={device.ip} 
                      device={device} 
                      isActive={activeIp === device.ip}
                      onClick={() => onSelectDevice(device.ip)}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
      
      <div className="sidebar-footer">
        <div className="status-indicator">
          <ShieldCheck size={14} className="text-encrypt" />
          <span>E2E Encrypted Network</span>
        </div>
      </div>
    </div>
  );
};
