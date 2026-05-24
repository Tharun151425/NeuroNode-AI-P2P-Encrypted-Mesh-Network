import React from 'react';
import { DeviceCard } from './DeviceCard';
import './Sidebar.css';
import { Radar } from 'lucide-react';

export const Sidebar = ({
  onlineDevices,
  offlineDevices,
  discoveredDevices = [],
  activeIp,
  onSelectDevice,
  isLoading,
  unreadCounts = {}
}) => {
  return (
    <div className="sidebar-inner">
      {isLoading ? (
        <div className="sidebar-loading animate-shimmer"></div>
      ) : (
        <>
          {/* Online NeuroNode Peers */}
          <div className="device-section">
            <h3 className="section-title text-success">
              <span className="dot bg-success"></span> NeuroNode Peers
            </h3>
            <div className="device-list">
              {onlineDevices.length === 0 ? (
                <div className="empty-section">No peers online yet.<br/>Ask your friend to open NeuroNode!</div>
              ) : (
                onlineDevices.map(device => (
                  <DeviceCard
                    key={device.ip}
                    device={device}
                    isActive={activeIp === device.ip}
                    onClick={() => onSelectDevice(device.ip)}
                    unreadCount={unreadCounts[device.ip] || 0}
                  />
                ))
              )}
            </div>
          </div>

          {/* Offline known peers */}
          {offlineDevices.length > 0 && (
            <div className="device-section mt-4">
              <h3 className="section-title text-muted">
                <span className="dot bg-muted"></span> Previously Seen
              </h3>
              <div className="device-list">
                {offlineDevices.map(device => (
                  <DeviceCard
                    key={device.ip}
                    device={device}
                    isActive={activeIp === device.ip}
                    onClick={() => onSelectDevice(device.ip)}
                    unreadCount={unreadCounts[device.ip] || 0}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Discovered LAN devices (not running NeuroNode) */}
          {discoveredDevices.length > 0 && (
            <div className="device-section mt-4">
              <h3 className="section-title text-discovered">
                <Radar size={12} /> On Network
              </h3>
              <div className="device-list">
                {discoveredDevices.map(device => (
                  <DeviceCard
                    key={device.ip}
                    device={device}
                    isActive={activeIp === device.ip}
                    onClick={() => onSelectDevice(device.ip)}
                    isDiscovered
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
