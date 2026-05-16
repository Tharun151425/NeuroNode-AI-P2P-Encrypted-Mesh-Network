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

    const handleProfileUpdated = (data) => {
      setDevices(prev => prev.map(device => {
        if (device.ip === data.ip) {
          return { ...device, displayName: data.displayName, avatarColor: data.avatarColor };
        }
        return device;
      }));
    };

    // Legacy TCP events (kept for compatibility)
    const handleConnectionStatus = () => fetchDevices();

    socket.on('device:online', handleDeviceOnline);
    socket.on('device:offline', handleDeviceOffline);
    socket.on('device:profile_updated', handleProfileUpdated);
    socket.on('connection:status', handleConnectionStatus);

    return () => {
      socket.off('device:online', handleDeviceOnline);
      socket.off('device:offline', handleDeviceOffline);
      socket.off('device:profile_updated', handleProfileUpdated);
      socket.off('connection:status', handleConnectionStatus);
    };
  }, [socket, fetchDevices]);

  const safeDevices = Array.isArray(devices) ? devices : [];
  const onlineDevices = safeDevices.filter(d => d.status === 'online' || d.connected);
  const offlineDevices = safeDevices.filter(d => d.status === 'offline' && !d.connected);

  return { devices: safeDevices, onlineDevices, offlineDevices, discoveredDevices, isLoading, refresh: fetchDevices };
};
