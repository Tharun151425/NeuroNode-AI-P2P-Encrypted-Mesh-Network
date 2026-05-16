import { useEffect, useState, useCallback } from 'react';
import { io } from 'socket.io-client';

let socketInstance = null;
let registered = false;

export function getClientId() {
  let id = localStorage.getItem('neuronode_clientId');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('neuronode_clientId', id);
  }
  return id;
}

function doRegister() {
  if (!socketInstance || !socketInstance.connected) return;
  const clientId = getClientId();
  const displayName = localStorage.getItem('neuronode_name') || 'Anonymous';
  const avatarColor = localStorage.getItem('neuronode_color') || '#7000FF';
  socketInstance.emit('register', { clientId, displayName, avatarColor });
  registered = true;
}

// Initialize socket once globally
function getSocket() {
  if (!socketInstance) {
    socketInstance = io('/', {
      reconnectionDelayMax: 10000,
      transports: ['websocket', 'polling']
    });

    socketInstance.on('connect', () => {
      doRegister();
    });
  }
  return socketInstance;
}

export const useSocket = () => {
  const [isConnected, setIsConnected] = useState(false);
  const [socket] = useState(() => getSocket());

  useEffect(() => {
    const onConnect = () => {
      setIsConnected(true);
      if (!registered) doRegister();
    };
    const onDisconnect = () => setIsConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);

    // Sync state if already connected
    setIsConnected(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [socket]);

  const emit = useCallback((event, data) => {
    if (socketInstance && socketInstance.connected) {
      socketInstance.emit(event, data);
    }
  }, []);

  return { socket, isConnected, emit };
};
