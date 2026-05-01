import axios from 'axios';

// Vercel React Best Practices: Initialize once
const api = axios.create({
  baseURL: '/api',
  timeout: 30000
});

// Device discovery
export const getDevices = () => api.get('/devices').then(res => res.data);

// Connection
export const connectToPeer = (ip) => api.post('/connect', { ip }).then(res => res.data);
export const disconnectPeer = (ip) => api.post('/disconnect', { ip }).then(res => res.data);
export const getConnections = () => api.get('/connections').then(res => res.data);

// Chat
export const sendChat = (ip, text) => api.post('/chat/send', { ip, text }).then(res => res.data);
export const sendClipboard = (ip, text) => api.post('/clipboard/send', { ip, text }).then(res => res.data);
export const broadcastChat = (text) => api.post('/chat/broadcast', { text }).then(res => res.data);
export const getChatHistory = (ip) => api.get(`/chat/history/${ip}`).then(res => res.data);

// File transfer
export const sendFile = (targetIp, file) => {
  const formData = new FormData();
  formData.append('targetIp', targetIp);
  formData.append('file', file);
  return api.post('/transfer/send', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }).then(res => res.data);
};

export const sendMultipleFiles = (targetIp, files) => {
  const formData = new FormData();
  formData.append('targetIp', targetIp);
  Array.from(files).forEach(file => {
    formData.append('files', file);
  });
  return api.post('/transfer/send-multiple', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }).then(res => res.data);
};

export const getActiveTransfers = () => api.get('/transfer/active').then(res => res.data);
export const getReceivedFiles = () => api.get('/transfer/received').then(res => res.data);
// Return blob for download
export const downloadFile = (id) => api.get(`/transfer/download/${id}`, { responseType: 'blob' }).then(res => res.data);
export const retryTransfer = (id) => api.post(`/transfer/retry/${id}`).then(res => res.data);
