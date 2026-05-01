import { useEffect, useState, useCallback } from 'react';
import { io } from 'socket.io-client';

// Advanced init once: initialize socket outside of component if possible
// but we might want it to connect only on mount.
let socketInstance = null;

export const useSocket = () => {
  const [isConnected, setIsConnected] = useState(false);
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    if (!socketInstance) {
      socketInstance = io('/', {
        reconnectionDelayMax: 10000,
        transports: ['websocket', 'polling']
      });
    }

    setSocket(socketInstance);

    const onConnect = () => setIsConnected(true);
    const onDisconnect = () => setIsConnected(false);

    socketInstance.on('connect', onConnect);
    socketInstance.on('disconnect', onDisconnect);

    // Initial state
    setIsConnected(socketInstance.connected);

    return () => {
      // Don't disconnect on unmount if we want to share the socket across the app,
      // just remove listeners.
      socketInstance.off('connect', onConnect);
      socketInstance.off('disconnect', onDisconnect);
    };
  }, []);

  // Use useCallback to keep function references stable
  const emit = useCallback((event, data) => {
    if (socketInstance && socketInstance.connected) {
      socketInstance.emit(event, data);
    }
  }, []);

  return { socket, isConnected, emit };
};
