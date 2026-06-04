import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
  timeout: 30000
});

// Helper: get virtualIp from localStorage (set during login/register)
function getVirtualIp() {
  return localStorage.getItem('neuronode_virtualIp') || '';
}

// ─── Auth ────────────────────────────────────────────────────────────────────
export const register = (username, displayName, avatarColor, password) =>
  api.post('/auth/register', { username, displayName, avatarColor, password }).then(r => r.data);

export const login = (username, password) =>
  api.post('/auth/login', { username, password }).then(r => r.data);

export const changePassword = (currentPassword, newPassword) =>
  api.post('/auth/change-password', { virtualIp: getVirtualIp(), currentPassword, newPassword }).then(r => r.data);

export const checkAdmin = () =>
  api.get('/admin/check', { params: { virtualIp: getVirtualIp() } }).then(r => r.data).catch(() => ({ isAdmin: false }));

// ─── Profile ─────────────────────────────────────────────────────────────────
export const getProfile = (username) =>
  api.get('/profile', { params: { username } }).then(r => r.data);

export const updateProfile = (displayName, avatarColor) =>
  api.post('/profile', { virtualIp: getVirtualIp(), displayName, avatarColor }).then(r => r.data);

// ─── Devices ─────────────────────────────────────────────────────────────────
export const getDevices = () =>
  api.get('/devices', { params: { virtualIp: getVirtualIp() } }).then(r => r.data);

// ─── Chat ────────────────────────────────────────────────────────────────────
export const getChatHistory = (targetIp) =>
  api.get(`/chat/history/${encodeURIComponent(targetIp)}`, { params: { clientId: getVirtualIp() } }).then(r => r.data);

export const editMessage = (msgId, text) =>
  api.put(`/chat/message/${msgId}`, { clientId: getVirtualIp(), text }).then(r => r.data);

export const deleteMessage = (msgId) =>
  api.delete(`/chat/message/${msgId}`, { params: { clientId: getVirtualIp() } }).then(r => r.data);

// Chat goes through Socket.IO
export const sendChat = (ip, text) => Promise.resolve({ success: true });
export const sendClipboard = (ip, text) => Promise.resolve({ success: true });
export const broadcastChat = (text) => Promise.resolve({ success: true });

// ─── File transfer ───────────────────────────────────────────────────────────
export const sendFile = (targetIp, file) => {
  const formData = new FormData();
  formData.append('targetIp', targetIp);
  formData.append('clientId', getVirtualIp());
  formData.append('file', file);
  return api.post('/transfer/send', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }).then(r => r.data);
};

export const sendMultipleFiles = (targetIp, files) => {
  const formData = new FormData();
  formData.append('targetIp', targetIp);
  formData.append('clientId', getVirtualIp());
  Array.from(files).forEach(file => formData.append('files', file));
  return api.post('/transfer/send-multiple', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }).then(r => r.data);
};

export const getActiveTransfers = () => api.get('/transfer/active').then(r => r.data);
export const getReceivedFiles = () => api.get('/transfer/received').then(r => r.data);
export const downloadFile = (id) => api.get(`/transfer/download/${id}`, { responseType: 'blob' }).then(r => r.data);
export const retryTransfer = (id) => api.post(`/transfer/retry/${id}`).then(r => r.data);

// ─── Connection ──────────────────────────────────────────────────────────────
export const connectToPeer = (ip) => Promise.resolve({ success: true });
export const disconnectPeer = (ip) => Promise.resolve({ success: true });
export const getConnections = () => Promise.resolve([]);

// Logout helper
export const logout = () => {
  localStorage.removeItem('neuronode_username');
  localStorage.removeItem('neuronode_name');
  localStorage.removeItem('neuronode_color');
  localStorage.removeItem('neuronode_virtualIp');
  localStorage.removeItem('neuronode_authed');
  window.location.reload();
};

// ─── Groups ──────────────────────────────────────────────────────────────────
export const getGroups = () => api.get('/groups', { params: { clientId: getVirtualIp() } }).then(r => r.data).catch(() => []);
export const createGroup = (name, description) =>
  api.post('/groups', { name, description, clientId: getVirtualIp() }).then(r => r.data);
export const getGroupDetails = (id) => api.get(`/groups/${id}`).then(r => r.data);
export const joinGroup = (id) => api.post(`/groups/${id}/join`, { clientId: getVirtualIp() }).then(r => r.data);
export const leaveGroup = (id) => api.post(`/groups/${id}/leave`, { clientId: getVirtualIp() }).then(r => r.data);
export const sendGroupMessage = (id, text) =>
  api.post(`/groups/${id}/message`, { text, clientId: getVirtualIp() }).then(r => r.data);
export const getGroupMessages = (id) => api.get(`/groups/${id}/messages`).then(r => r.data);
export const deleteGroupMessage = (groupId, msgId) =>
  api.delete(`/groups/${groupId}/messages/${msgId}`).then(r => r.data);
export const inviteToGroup = (groupId, deviceIp) =>
  api.post(`/groups/${groupId}/invite`, { deviceIp, clientId: getVirtualIp() }).then(r => r.data);
export const getPendingInvites = () => api.get('/groups/invites/pending', { params: { clientId: getVirtualIp() } }).then(r => r.data).catch(() => []);
export const respondToInvite = (inviteId, accept) =>
  api.post(`/groups/invites/${inviteId}/respond`, { accept, clientId: getVirtualIp() }).then(r => r.data);

// Group management (admin)
export const renameGroup = (groupId, name, description) =>
  api.put(`/groups/${groupId}`, { name, description, clientId: getVirtualIp() }).then(r => r.data);
export const kickMember = (groupId, deviceIp) =>
  api.delete(`/groups/${groupId}/members/${encodeURIComponent(deviceIp)}`, { params: { clientId: getVirtualIp() } }).then(r => r.data);
export const searchUsers = (query) =>
  api.get('/users/search', { params: { q: query } }).then(r => r.data).catch(() => []);

// ─── Network ─────────────────────────────────────────────────────────────────
export const getNetworkEdges = () => api.get('/network/edges').then(r => r.data).catch(() => []);
export const getBlastRadius = (ip) => api.get(`/network/blast-radius/${ip}`).then(r => r.data).catch(() => ({ atRiskIps: [] }));

// ─── Anomaly / Quarantine ────────────────────────────────────────────────────
export const getAnomalyScores = () => api.get('/anomaly/scores').then(r => r.data).catch(() => []);
export const getAnomalyStatus = () => api.get('/anomaly/status').then(r => r.data).catch(() => ({ mlOnline: false, detectionMode: 'rule_based' }));
export const appealQuarantine = (ip) => api.post('/quarantine/appeal', { ip }).then(r => r.data);

// ─── Admin ───────────────────────────────────────────────────────────────────
export const getAdminStats = () => api.get('/admin/stats').then(r => r.data);
export const getAdminTraffic = (limit = 100) => api.get('/admin/traffic', { params: { limit } }).then(r => r.data);
export const resetLastHour = () => api.post('/admin/reset-last-hour').then(r => r.data);
export const resetEnforcement = () => api.post('/admin/reset-enforcement').then(r => r.data);
export const getAdminReports = () => api.get('/admin/reports').then(r => r.data).catch(() => []);
export const adminReportAction = (id, action, adminNotes) =>
  api.post(`/admin/reports/${id}/action`, { action, adminNotes }).then(r => r.data);
export const getAdminIncidents = () => api.get('/admin/incidents').then(r => r.data).catch(() => []);
export const adminLogin = (password) => api.post('/admin/login', { password }).then(r => r.data);

// ─── Script Reports ──────────────────────────────────────────────────────────
export const submitScriptReport = (reporterIp, reportedIp, files, reason) =>
  api.post('/report/script', { reporterIp, reportedIp, files, reason }).then(r => r.data);

// Export helper
export { getVirtualIp };
