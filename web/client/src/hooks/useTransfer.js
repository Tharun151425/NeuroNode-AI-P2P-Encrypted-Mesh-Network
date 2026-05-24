import { useState, useEffect, useCallback } from 'react';
import { getVirtualIp } from '../services/api';
import { useSocket } from './useSocket';

// File extensions blocked for security — must match server list
const BLOCKED_EXTENSIONS = ['.exe', '.bat', '.cmd', '.ps1', '.vbs', '.scr', '.msi', '.com', '.dll', '.sys'];
const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100 MB

function getExtension(filename) {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot).toLowerCase() : '';
}

export const useTransfer = (activeIp) => {
  const [transfers, setTransfers] = useState({});
  const [uploadStatus, setUploadStatus] = useState(null); // { state: 'uploading'|'error'|'success', fileName, progress, error }
  const { socket } = useSocket();

  // Listen for file events
  useEffect(() => {
    if (!socket) return;

    const handleFileReceived = (data) => {
      setTransfers(prev => ({
        ...prev,
        [data.id]: {
          ...data,
          status: 'completed',
          progress: 100
        }
      }));
      // Clear upload status on success (for sender)
      if (data.isMine) {
        setUploadStatus({ state: 'success', fileName: data.fileName, progress: 100 });
        setTimeout(() => setUploadStatus(null), 3000);
      }
    };

    const handleFileError = (data) => {
      console.error('File transfer error:', data.error);
      setUploadStatus({ state: 'error', error: data.error || 'File transfer failed' });
      setTimeout(() => setUploadStatus(null), 5000);
    };

    const handleFileRejected = (data) => {
      console.error('File rejected:', data.reason);
      setUploadStatus({
        state: 'error',
        fileName: data.fileName,
        error: data.reason || `File "${data.fileName}" was rejected.`
      });
      setTimeout(() => setUploadStatus(null), 6000);
    };

    socket.on('file:received', handleFileReceived);
    socket.on('file:error', handleFileError);
    socket.on('file:rejected', handleFileRejected);

    return () => {
      socket.off('file:received', handleFileReceived);
      socket.off('file:error', handleFileError);
      socket.off('file:rejected', handleFileRejected);
    };
  }, [socket]);

  const sendSingleFile = useCallback(async (file) => {
    if (!activeIp || !file || !socket) return;

    // Client-side validation: blocked extensions
    const ext = getExtension(file.name);
    if (BLOCKED_EXTENSIONS.includes(ext)) {
      setUploadStatus({
        state: 'error',
        fileName: file.name,
        error: `File rejected: "${ext}" files are not permitted for security reasons.\nBlocked: ${BLOCKED_EXTENSIONS.join(', ')}`
      });
      setTimeout(() => setUploadStatus(null), 6000);
      return;
    }

    // Client-side validation: file size
    if (file.size > MAX_FILE_SIZE) {
      setUploadStatus({
        state: 'error',
        fileName: file.name,
        error: `File too large: ${(file.size / 1024 / 1024).toFixed(1)} MB exceeds the 100 MB limit.`
      });
      setTimeout(() => setUploadStatus(null), 5000);
      return;
    }

    // Show uploading status
    setUploadStatus({ state: 'uploading', fileName: file.name, progress: 0 });

    // Read file as base64 and send via Socket.IO
    const reader = new FileReader();
    reader.onprogress = (e) => {
      if (e.lengthComputable) {
        const pct = Math.round((e.loaded / e.total) * 90); // 0-90% is reading, 90-100% is sending
        setUploadStatus(prev => prev ? { ...prev, progress: pct } : null);
      }
    };
    reader.onload = () => {
      setUploadStatus(prev => prev ? { ...prev, progress: 95, state: 'uploading' } : null);
      const base64 = reader.result.split(',')[1]; // Remove data:... prefix
      socket.emit('file:send', {
        virtualIp: getVirtualIp(),
        targetIp: activeIp,
        fileName: file.name,
        fileData: base64,
        fileSize: file.size,
        fileType: file.type
      });
      // Note: final success/error comes from server events (file:received / file:rejected)
    };
    reader.onerror = () => {
      setUploadStatus({
        state: 'error',
        fileName: file.name,
        error: 'Failed to read file. The file may be corrupted or too large.'
      });
      setTimeout(() => setUploadStatus(null), 5000);
    };
    reader.readAsDataURL(file);
  }, [activeIp, socket]);

  const sendBatchFiles = useCallback(async (files) => {
    if (!activeIp || !files || files.length === 0) return;
    for (const file of Array.from(files)) {
      await sendSingleFile(file);
      // Small delay between files
      await new Promise(r => setTimeout(r, 200));
    }
  }, [activeIp, sendSingleFile]);

  const clearUploadStatus = useCallback(() => {
    setUploadStatus(null);
  }, []);

  return { transfers, sendSingleFile, sendBatchFiles, uploadStatus, clearUploadStatus };
};
