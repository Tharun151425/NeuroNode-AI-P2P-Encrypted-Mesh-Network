import { useEffect, useState, useCallback } from 'react';
import { io } from 'socket.io-client';

let socketInstance = null;
let registered = false;

function doRegister() {
  if (!socketInstance || !socketInstance.connected) return;
  const virtualIp = localStorage.getItem('neuronode_virtualIp');
  if (!virtualIp) return; // Not logged in yet
  const displayName = localStorage.getItem('neuronode_name') || 'Anonymous';
  const avatarColor = localStorage.getItem('neuronode_color') || '#7000FF';
  socketInstance.emit('register', { virtualIp, displayName, avatarColor });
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
      registered = false; // re-register on reconnect
      doRegister();
    });
  }
  return socketInstance;
}

// Call this after login/register to re-register the socket
export function reRegisterSocket() {
  registered = false;
  doRegister();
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
