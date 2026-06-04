import { useState, useEffect, useCallback, useRef } from 'react';
import { getDevices } from '../services/api';
import { useSocket } from './useSocket';

export const useDevices = () => {
  const [devices, setDevices] = useState([]);
  const [discoveredDevices, setDiscoveredDevices] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const { socket } = useSocket();
  const pollIntervalRef = useRef(null);

  const fetchDevices = useCallback(async () => {
    try {
      const data = await getDevices();

      if (data && typeof data === 'object') {
        const allPeers = [
          ...(data.online || []).map(d => ({ ...d, status: 'online' })),
          ...(data.offline || []).map(d => ({ ...d, status: 'offline' }))
        ];
        setDevices(allPeers);
        setDiscoveredDevices(data.discovered || []);
      } else if (Array.isArray(data)) {
        setDevices(data);
      } else {
        setDevices([]);
      }
    } catch (error) {
      console.error('Failed to fetch devices:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDevices();
    pollIntervalRef.current = setInterval(fetchDevices, 15000);
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [fetchDevices]);

  // Socket event listeners for real-time updates
  useEffect(() => {
    if (!socket) return;

    const handleDeviceOnline = (data) => {
      // A new web client came online — refresh the list
      fetchDevices();
    };

    const handleDeviceOffline = (data) => {
      setDevices(prev => prev.map(device => {
        if (device.ip === data.ip) {
          return { ...device, connected: false, status: 'offline', lastSeen: new Date().toISOString() };
        }
        return device;
      }));
      // Also refresh to get accurate list
      fetchDevices();
    };

    // WP1 FIX: Status sync gives us the authoritative online list on connect
    const handleStatusSync = (onlineList) => {
      if (Array.isArray(onlineList)) {
        // Immediately update devices: anything in onlineList is online
        const onlineIps = new Set(onlineList.map(u => u.ip));
        setDevices(prev => prev.map(device => {
          if (onlineIps.has(device.ip)) {
            const onlineData = onlineList.find(u => u.ip === device.ip);
            return {
              ...device,
              connected: true,
              status: 'online',
              displayName: onlineData?.displayName || device.displayName,
              avatarColor: onlineData?.avatarColor || device.avatarColor
            };
          }
          return device;
        }));
        // Then do a full refetch to also get newly registered devices
        fetchDevices();
      }
    };

    const handleProfileUpdated = (data) => {
      setDevices(prev => prev.map(device => {
        if (device.ip === data.ip) {
          return { ...device, displayName: data.displayName, avatarColor: data.avatarColor };
        }
        return device;
      }));
    };

    // Enforcement events — update device status visually
    const handleBlacklisted = (data) => {
      setDevices(prev => prev.map(device => {
        if (device.ip === data.ip) {
          return { ...device, blacklisted: true, blastRadiusTier: 1, status: 'blacklisted' };
        }
        return device;
      }));
    };

    const handleQuarantined = (data) => {
      setDevices(prev => prev.map(device => {
        if (device.ip === data.ip) {
          return { ...device, isQuarantined: true, blastRadiusTier: 2 };
        }
        return device;
      }));
    };

    const handleSlowChat = (data) => {
      setDevices(prev => prev.map(device => {
        if (device.ip === data.ip) {
          return { ...device, blastRadiusTier: 3, slowChatUntil: data.slowChatUntil };
        }
        return device;
      }));
    };

    const handleEnforcementReset = () => {
      setDevices(prev => prev.map(device => ({
        ...device, blacklisted: false, isQuarantined: false, blastRadiusTier: null,
        slowChatUntil: null, threatSummary: null, status: device.connected ? 'online' : 'offline'
      })));
      fetchDevices();
    };

    // Legacy TCP events (kept for compatibility)
    const handleConnectionStatus = () => fetchDevices();

    socket.on('device:online', handleDeviceOnline);
    socket.on('device:offline', handleDeviceOffline);
    socket.on('device:status_sync', handleStatusSync);
    socket.on('device:profile_updated', handleProfileUpdated);
    socket.on('connection:status', handleConnectionStatus);
    socket.on('enforcement:blacklisted', handleBlacklisted);
    socket.on('enforcement:quarantined', handleQuarantined);
    socket.on('enforcement:slow_chat', handleSlowChat);
    socket.on('enforcement:reset', handleEnforcementReset);

    return () => {
      socket.off('device:online', handleDeviceOnline);
      socket.off('device:offline', handleDeviceOffline);
      socket.off('device:status_sync', handleStatusSync);
      socket.off('device:profile_updated', handleProfileUpdated);
      socket.off('connection:status', handleConnectionStatus);
      socket.off('enforcement:blacklisted', handleBlacklisted);
      socket.off('enforcement:quarantined', handleQuarantined);
      socket.off('enforcement:slow_chat', handleSlowChat);
      socket.off('enforcement:reset', handleEnforcementReset);
    };
  }, [socket, fetchDevices]);

  const safeDevices = Array.isArray(devices) ? devices : [];
  const onlineDevices = safeDevices.filter(d => d.status === 'online' || d.connected);
  const offlineDevices = safeDevices.filter(d => d.status === 'offline' && !d.connected);

  return { devices: safeDevices, onlineDevices, offlineDevices, discoveredDevices, isLoading, refresh: fetchDevices };
};
