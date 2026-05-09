import axios from 'axios';

// Vercel React Best Practices: Initialize once
const api = axios.create({
  baseURL: '/api',
  timeout: 30000
});

// ─── Device discovery ────────────────────────────────────────────────────────
export const getDevices = () => api.get('/devices').then(res => res.data);

// ─── Connection ──────────────────────────────────────────────────────────────
export const connectToPeer = (ip) => api.post('/connect', { ip }).then(res => res.data);
export const disconnectPeer = (ip) => api.post('/disconnect', { ip }).then(res => res.data);
export const getConnections = () => api.get('/connections').then(res => res.data);

// ─── Chat ────────────────────────────────────────────────────────────────────
export const sendChat = (ip, text) => api.post('/chat/send', { ip, text }).then(res => res.data);
export const sendClipboard = (ip, text) => api.post('/clipboard/send', { ip, text }).then(res => res.data);
export const broadcastChat = (text) => api.post('/chat/broadcast', { text }).then(res => res.data);
export const getChatHistory = (ip) => api.get(`/chat/history/${ip}`).then(res => res.data);

// ─── File transfer ───────────────────────────────────────────────────────────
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
export const downloadFile = (id) => api.get(`/transfer/download/${id}`, { responseType: 'blob' }).then(res => res.data);
export const retryTransfer = (id) => api.post(`/transfer/retry/${id}`).then(res => res.data);

// ─── Profile ─────────────────────────────────────────────────────────────────
export const getProfile = () => api.get('/profile').then(res => res.data);
export const updateProfile = (displayName, avatarColor) => 
  api.post('/profile', { displayName, avatarColor }).then(res => res.data);

// ─── Groups ──────────────────────────────────────────────────────────────────
export const getGroups = () => api.get('/groups').then(res => res.data);
export const createGroup = (name, description) => 
  api.post('/groups', { name, description }).then(res => res.data);
export const getGroupDetails = (id) => api.get(`/groups/${id}`).then(res => res.data);
export const joinGroup = (id) => api.post(`/groups/${id}/join`).then(res => res.data);
export const leaveGroup = (id) => api.post(`/groups/${id}/leave`).then(res => res.data);
export const sendGroupMessage = (id, text) => 
  api.post(`/groups/${id}/message`, { text }).then(res => res.data);
export const getGroupMessages = (id) => api.get(`/groups/${id}/messages`).then(res => res.data);
export const deleteGroupMessage = (groupId, msgId) => 
  api.delete(`/groups/${groupId}/messages/${msgId}`).then(res => res.data);
export const inviteToGroup = (groupId, deviceIp) => 
  api.post(`/groups/${groupId}/invite`, { deviceIp }).then(res => res.data);
export const getPendingInvites = () => api.get('/groups/invites/pending').then(res => res.data);
export const respondToInvite = (inviteId, accept) => 
  api.post(`/groups/invites/${inviteId}/respond`, { accept }).then(res => res.data);

// ─── Anomaly / Quarantine ────────────────────────────────────────────────────
export const getAnomalyScores = () => api.get('/anomaly/scores').then(res => res.data);
export const getAnomalyStatus = () => api.get('/anomaly/status').then(res => res.data);
export const appealQuarantine = (ip) => api.post('/quarantine/appeal', { ip }).then(res => res.data);
