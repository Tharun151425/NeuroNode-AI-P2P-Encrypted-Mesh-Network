import { useState, useEffect, useCallback } from 'react';
import { sendFile, sendMultipleFiles, getActiveTransfers, retryTransfer } from '../services/api';
import { useSocket } from './useSocket';

export const useTransfer = (activeIp) => {
  const [transfers, setTransfers] = useState({});
  const { socket } = useSocket();

  // Fetch initial active transfers
  useEffect(() => {
    let isMounted = true;
    const loadTransfers = async () => {
      try {
        const active = await getActiveTransfers();
        if (isMounted && Array.isArray(active)) {
          const transfersMap = {};
          active.forEach(t => {
            transfersMap[t.id] = t;
          });
          setTransfers(transfersMap);
        }
      } catch (err) {
        console.error('Failed to load active transfers', err);
      }
    };
    loadTransfers();
    return () => { isMounted = false; };
  }, []);

  // Listen for socket events
  useEffect(() => {
    if (!socket) return;

    const handleProgress = (data) => {
      // data: { id, progress, status, transferred, total }
      setTransfers(prev => ({
        ...prev,
        [data.id]: {
          ...(prev[data.id] || {}),
          ...data
        }
      }));
    };

    const handleComplete = (data) => {
      // data: { id, status, hash, path }
      setTransfers(prev => ({
        ...prev,
        [data.id]: {
          ...(prev[data.id] || {}),
          ...data,
          progress: 100,
          status: 'completed'
        }
      }));
    };

    const handleError = (data) => {
      setTransfers(prev => ({
        ...prev,
        [data.id]: {
          ...(prev[data.id] || {}),
          ...data,
          status: 'error'
        }
      }));
    };

    socket.on('transfer:progress', handleProgress);
    socket.on('transfer:complete', handleComplete);
    socket.on('transfer:error', handleError);

    return () => {
      socket.off('transfer:progress', handleProgress);
      socket.off('transfer:complete', handleComplete);
      socket.off('transfer:error', handleError);
    };
  }, [socket]);

  const sendSingleFile = useCallback(async (file) => {
    if (!activeIp || !file) return;
    try {
      await sendFile(activeIp, file);
    } catch (err) {
      console.error('File send error:', err);
      throw err;
    }
  }, [activeIp]);

  const sendBatchFiles = useCallback(async (files) => {
    if (!activeIp || !files || files.length === 0) return;
    try {
      await sendMultipleFiles(activeIp, files);
    } catch (err) {
      console.error('Multiple files send error:', err);
      throw err;
    }
  }, [activeIp]);

  const retry = useCallback(async (id) => {
    try {
      await retryTransfer(id);
    } catch (err) {
      console.error('Retry error:', err);
      throw err;
    }
  }, []);

  return { transfers, sendSingleFile, sendBatchFiles, retry };
};
