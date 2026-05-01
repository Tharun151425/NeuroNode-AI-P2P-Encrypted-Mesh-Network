import { useState, useEffect, useCallback, useRef } from 'react';
import { getDevices } from '../services/api';
import { useSocket } from './useSocket';

export const useDevices = () => {
  const [devices, setDevices] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const { socket } = useSocket();
  const pollIntervalRef = useRef(null);

  // Vercel practice: Stable callback with useCallback
  const fetchDevices = useCallback(async () => {
    try {
      const data = await getDevices();
      if (data && typeof data === 'object' && Array.isArray(data.online) && Array.isArray(data.offline)) {
        const allDevices = [
          ...data.online.map(d => ({ ...d, status: 'online' })),
          ...data.offline.map(d => ({ ...d, status: 'offline' }))
        ];
        setDevices(allDevices);
      } else if (Array.isArray(data)) {
        setDevices(data);
      } else {
        console.error('Invalid data format received for devices:', data);
        setDevices([]);
      }
    } catch (error) {
      console.error('Failed to fetch devices:', error);
      // Don't overwrite existing devices on network failure
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDevices();

    // Polling every 15 seconds
    pollIntervalRef.current = setInterval(() => {
      fetchDevices();
    }, 15000);

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [fetchDevices]);

  // Socket event listeners for real-time connection status
  useEffect(() => {
    if (!socket) return;

    // Vercel practice: Deduplicate global event listeners
    // Avoid re-creating these functions if unnecessary
    const handleConnectionStatus = (data) => {
      // data: { ip, hostname, connected }
      setDevices(prev => prev.map(device => {
        if (device.ip === data.ip || (device.knownIps && device.knownIps.includes(data.ip))) {
          return { ...device, connected: data.connected, ip: data.ip };
        }
        return device;
      }));
    };

    const handleEncryptionReady = (data) => {
      // data: { ip }
      setDevices(prev => prev.map(device => {
        if (device.ip === data.ip || (device.knownIps && device.knownIps.includes(data.ip))) {
          return { ...device, encrypted: true, connected: true };
        }
        return device;
      }));
    };

    const handlePeerDisconnected = (data) => {
      // data: { ip }
      setDevices(prev => prev.map(device => {
        if (device.ip === data.ip || (device.knownIps && device.knownIps.includes(data.ip))) {
          return { ...device, connected: false, encrypted: false, lastSeen: new Date().toISOString() };
        }
        return device;
      }));
    };

    socket.on('connection:status', handleConnectionStatus);
    socket.on('encryption:ready', handleEncryptionReady);
    socket.on('peer:disconnected', handlePeerDisconnected);

    return () => {
      socket.off('connection:status', handleConnectionStatus);
      socket.off('encryption:ready', handleEncryptionReady);
      socket.off('peer:disconnected', handlePeerDisconnected);
    };
  }, [socket]);

  // Derived state to avoid recalculating in render
  // Vercel practice: rerender-derived-state-no-effect
  const safeDevices = Array.isArray(devices) ? devices : [];
  const onlineDevices = safeDevices.filter(d => d.status === 'online' || d.connected);
  const offlineDevices = safeDevices.filter(d => d.status !== 'online' && !d.connected);

  return { devices, onlineDevices, offlineDevices, isLoading, refresh: fetchDevices };
};
