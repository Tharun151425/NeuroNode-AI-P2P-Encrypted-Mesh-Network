import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 30000
});

// Helper to get clientId from localStorage
function getClientId() {
  let id = localStorage.getItem('neuronode_clientId');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('neuronode_clientId', id);
  }
  return id;
}

// ─── Auth ────────────────────────────────────────────────────────────────────
export const register = (displayName, avatarColor, password) =>
  api.post('/auth/register', { clientId: getClientId(), displayName, avatarColor, password }).then(r => r.data);

export const login = (password) =>
  api.post('/auth/login', { clientId: getClientId(), password }).then(r => r.data);

// ─── Profile ─────────────────────────────────────────────────────────────────
export const getProfile = () =>
  api.get('/profile', { params: { clientId: getClientId() } }).then(r => r.data);

export const updateProfile = (displayName, avatarColor) =>
  api.post('/profile', { clientId: getClientId(), displayName, avatarColor }).then(r => r.data);

// ─── Devices ─────────────────────────────────────────────────────────────────
export const getDevices = () =>
  api.get('/devices', { params: { clientId: getClientId() } }).then(r => r.data);

// ─── Chat ────────────────────────────────────────────────────────────────────
export const getChatHistory = (targetIp) =>
  api.get(`/chat/history/${encodeURIComponent(targetIp)}`, { params: { clientId: getClientId() } }).then(r => r.data);

export const editMessage = (msgId, text) =>
  api.put(`/chat/message/${msgId}`, { clientId: getClientId(), text }).then(r => r.data);

export const deleteMessage = (msgId) =>
  api.delete(`/chat/message/${msgId}`, { params: { clientId: getClientId() } }).then(r => r.data);

// These are kept for compatibility but chat now goes through Socket.IO
export const sendChat = (ip, text) => Promise.resolve({ success: true });
export const sendClipboard = (ip, text) => Promise.resolve({ success: true });
export const broadcastChat = (text) => Promise.resolve({ success: true });

// ─── File transfer ───────────────────────────────────────────────────────────
export const sendFile = (targetIp, file) => {
  const formData = new FormData();
  formData.append('targetIp', targetIp);
  formData.append('clientId', getClientId());
  formData.append('file', file);
  return api.post('/transfer/send', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }).then(r => r.data);
};

export const sendMultipleFiles = (targetIp, files) => {
  const formData = new FormData();
  formData.append('targetIp', targetIp);
  formData.append('clientId', getClientId());
  Array.from(files).forEach(file => formData.append('files', file));
  return api.post('/transfer/send-multiple', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }).then(r => r.data);
};

export const getActiveTransfers = () => api.get('/transfer/active').then(r => r.data);
export const getReceivedFiles = () => api.get('/transfer/received').then(r => r.data);
export const downloadFile = (id) => api.get(`/transfer/download/${id}`, { responseType: 'blob' }).then(r => r.data);
export const retryTransfer = (id) => api.post(`/transfer/retry/${id}`).then(r => r.data);

// ─── Connection (kept for TCP peers if any) ──────────────────────────────────
export const connectToPeer = (ip) => Promise.resolve({ success: true });
export const disconnectPeer = (ip) => Promise.resolve({ success: true });
export const getConnections = () => Promise.resolve([]);

// ─── Groups ──────────────────────────────────────────────────────────────────
export const getGroups = () => api.get('/groups').then(r => r.data).catch(() => []);
export const createGroup = (name, description) =>
  api.post('/groups', { name, description, clientId: getClientId() }).then(r => r.data);
export const getGroupDetails = (id) => api.get(`/groups/${id}`).then(r => r.data);
export const joinGroup = (id) => api.post(`/groups/${id}/join`, { clientId: getClientId() }).then(r => r.data);
export const leaveGroup = (id) => api.post(`/groups/${id}/leave`, { clientId: getClientId() }).then(r => r.data);
export const sendGroupMessage = (id, text) =>
  api.post(`/groups/${id}/message`, { text, clientId: getClientId() }).then(r => r.data);
export const getGroupMessages = (id) => api.get(`/groups/${id}/messages`).then(r => r.data);
export const deleteGroupMessage = (groupId, msgId) =>
  api.delete(`/groups/${groupId}/messages/${msgId}`).then(r => r.data);
export const inviteToGroup = (groupId, deviceIp) =>
  api.post(`/groups/${groupId}/invite`, { deviceIp, clientId: getClientId() }).then(r => r.data);
export const getPendingInvites = () => api.get('/groups/invites/pending', { params: { clientId: getClientId() } }).then(r => r.data).catch(() => []);
export const respondToInvite = (inviteId, accept) =>
  api.post(`/groups/invites/${inviteId}/respond`, { accept, clientId: getClientId() }).then(r => r.data);

// ─── Anomaly / Quarantine ────────────────────────────────────────────────────
export const getAnomalyScores = () => api.get('/anomaly/scores').then(r => r.data).catch(() => []);
export const getAnomalyStatus = () => api.get('/anomaly/status').then(r => r.data).catch(() => ({ mlOnline: false, detectionMode: 'rule_based' }));
export const appealQuarantine = (ip) => api.post('/quarantine/appeal', { ip }).then(r => r.data);

// ─── Admin ───────────────────────────────────────────────────────────────────
export const getAdminStats = () => api.get('/admin/stats').then(r => r.data);
export const getAdminTraffic = (limit = 100) => api.get('/admin/traffic', { params: { limit } }).then(r => r.data);

// Export helper
export { getClientId };
