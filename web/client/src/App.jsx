import React, { useState, useEffect, useCallback } from 'react';
import { Sidebar } from './components/Sidebar/Sidebar';
import { DeviceInfo } from './components/Header/DeviceInfo';
import { ChatWindow } from './components/Chat/ChatWindow';
import { ChatInput } from './components/Chat/ChatInput';
import { NetworkGraph } from './components/NetworkGraph/NetworkGraph';
import { GroupList } from './components/Groups/GroupList';
import { GroupChat } from './components/Groups/GroupChat';
import { AdminDashboard } from './components/Admin/AdminDashboard';
import { Onboarding } from './components/Onboarding/Onboarding';
import { useDevices } from './hooks/useDevices';
import { useChat } from './hooks/useChat';
import { useTransfer } from './hooks/useTransfer';
import { useSocket } from './hooks/useSocket';
import { useGroups } from './hooks/useGroups';
import { useAnomaly } from './hooks/useAnomaly';
import { getProfile, login, register } from './services/api';
import { getClientId } from './services/api';
import { MessageSquare, Users, Network, Shield, RefreshCw, Settings } from 'lucide-react';
import './App.css';

function App() {
  const [activeIp, setActiveIp] = useState(null);
  const [activeTab, setActiveTab] = useState('chat');
  const [profile, setProfile] = useState(null);
  const [authState, setAuthState] = useState('loading'); // 'loading' | 'login' | 'register' | 'ready'
  const [authError, setAuthError] = useState('');

  const { socket, isConnected } = useSocket();

  const { onlineDevices, offlineDevices, discoveredDevices, isLoading: isDevicesLoading, devices, refresh: refreshDevices } = useDevices();
  const { messages, isLoading: isChatLoading, sendMessage, sendClipboardData } = useChat(activeIp);
  const { transfers, sendSingleFile, sendBatchFiles } = useTransfer(activeIp);

  let groupHook = {};
  try {
    groupHook = useGroups();
  } catch {
    groupHook = { groups: [], activeGroupId: null, setActiveGroupId: () => {}, activeGroup: null, groupMessages: [], pendingInvites: [], createGroup: () => {}, sendGroupMessage: () => {}, deleteGroupMessage: () => {}, respondToInvite: () => {}, inviteToGroup: () => {}, leaveGroup: () => {} };
  }
  const { groups, activeGroupId, setActiveGroupId, activeGroup, groupMessages, pendingInvites, createGroup, sendGroupMessage, deleteGroupMessage, respondToInvite, inviteToGroup, leaveGroup } = groupHook;

  const { quarantineAlerts, mlOnline } = useAnomaly();

  const activeDevice = devices.find(d => d.ip === activeIp);

  // Auto-refresh devices every 30 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      refreshDevices();
    }, 30000);
    return () => clearInterval(interval);
  }, [refreshDevices]);

  // Check auth state on mount
  useEffect(() => {
    const savedName = localStorage.getItem('neuronode_name');
    const savedPass = localStorage.getItem('neuronode_authed');

    if (savedName && savedPass) {
      // Try to login automatically
      getProfile()
        .then(p => {
          if (p && p.displayName) {
            setProfile(p);
            setAuthState('ready');
          } else {
            setAuthState('login');
          }
        })
        .catch(() => setAuthState('login'));
    } else {
      setAuthState('register');
    }
  }, []);

  const handleRegister = async (name, color, password) => {
    setAuthError('');
    try {
      const result = await register(name, color, password);
      localStorage.setItem('neuronode_name', name);
      localStorage.setItem('neuronode_color', color);
      localStorage.setItem('neuronode_authed', 'true');
      setProfile(result.device);
      setAuthState('ready');

      // Re-register with socket
      if (socket && socket.connected) {
        socket.emit('register', { clientId: getClientId(), displayName: name, avatarColor: color });
      }
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      if (msg.includes('already registered')) {
        setAuthState('login');
        setAuthError('Account exists. Please login.');
      } else {
        setAuthError(msg);
      }
    }
  };

  const handleLogin = async (password) => {
    setAuthError('');
    try {
      const result = await login(password);
      localStorage.setItem('neuronode_name', result.device.displayName);
      localStorage.setItem('neuronode_color', result.device.avatarColor);
      localStorage.setItem('neuronode_authed', 'true');
      setProfile(result.device);
      setAuthState('ready');

      if (socket && socket.connected) {
        socket.emit('register', { clientId: getClientId(), displayName: result.device.displayName, avatarColor: result.device.avatarColor });
      }
    } catch (err) {
      setAuthError(err.response?.data?.error || err.message);
    }
  };

  const handleSelectDevice = (ip) => {
    setActiveIp(ip);
  };

  const handleRefresh = () => {
    refreshDevices();
  };

  const tabs = [
    { id: 'chat', label: 'Chat', icon: <MessageSquare size={16} /> },
    { id: 'groups', label: 'Rooms', icon: <Users size={16} />, badge: pendingInvites?.length || null },
    { id: 'network', label: 'Network', icon: <Network size={16} /> },
    { id: 'admin', label: 'Admin', icon: <Settings size={16} /> },
  ];

  // ─── AUTH SCREENS ───────────────────────────────────────────────────────
  if (authState === 'loading') {
    return <div className="app-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ textAlign: 'center', color: 'var(--text-muted)' }}>Loading...</div>
    </div>;
  }

  if (authState === 'register' || authState === 'login') {
    return <Onboarding
      mode={authState}
      error={authError}
      onRegister={handleRegister}
      onLogin={handleLogin}
      onSwitchMode={() => {
        setAuthState(authState === 'register' ? 'login' : 'register');
        setAuthError('');
      }}
    />;
  }

  return (
    <div className="app-container">
      {/* Sidebar */}
      <div className="app-sidebar glass-panel">
        <div className="tab-nav">
          {tabs.map(tab => (
            <button
              key={tab.id}
              className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              title={tab.label}
            >
              {tab.icon}
              <span className="tab-label">{tab.label}</span>
              {tab.badge && <span className="tab-badge">{tab.badge}</span>}
            </button>
          ))}
        </div>

        <div className="sidebar-content scrollbar-hide">
          {activeTab === 'chat' && (
            <>
              <div style={{ padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {isConnected ? '● Connected' : '○ Offline'}
                </span>
                <button
                  onClick={handleRefresh}
                  style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}
                  title="Refresh devices"
                >
                  <RefreshCw size={14} />
                </button>
              </div>
              <Sidebar
                onlineDevices={onlineDevices}
                offlineDevices={offlineDevices}
                discoveredDevices={discoveredDevices}
                activeIp={activeIp}
                onSelectDevice={handleSelectDevice}
                isLoading={isDevicesLoading}
              />
            </>
          )}
          {activeTab === 'groups' && (
            <GroupList
              groups={groups || []}
              activeGroupId={activeGroupId}
              onSelectGroup={setActiveGroupId}
              onCreateGroup={createGroup}
              pendingInvites={pendingInvites || []}
              onRespondInvite={respondToInvite}
            />
          )}
          {activeTab === 'network' && (
            <div className="network-sidebar-info">
              <div className="ai-status glass-panel">
                <Shield size={16} className={mlOnline ? 'text-encrypt' : ''} />
                <div>
                  <h4>AI Overwatcher</h4>
                  <span className={mlOnline ? 'status-online' : 'status-offline'}>
                    {mlOnline ? 'Neural Network Active' : 'Rule-Based Detection'}
                  </span>
                </div>
              </div>
              <div className="network-stats">
                <div className="stat">
                  <span className="stat-value">{onlineDevices.length}</span>
                  <span className="stat-label">Online</span>
                </div>
                <div className="stat">
                  <span className="stat-value">{quarantineAlerts.length}</span>
                  <span className="stat-label">Threats</span>
                </div>
                <div className="stat">
                  <span className="stat-value">{devices.length}</span>
                  <span className="stat-label">Peers</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="sidebar-footer">
          <div className="profile-info">
            <div className="profile-avatar" style={{ background: profile?.avatarColor || '#00F0FF' }}>
              {(profile?.displayName || '?').charAt(0).toUpperCase()}
            </div>
            <div className="profile-details">
              <span className="profile-name">{profile?.displayName || 'Loading...'}</span>
              <span className="profile-ip text-mono">{profile?.ip || ''}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="main-content">
        {activeTab === 'chat' && (
          <>
            {activeIp ? (
              <>
                <DeviceInfo device={activeDevice} />
                <ChatWindow
                  messages={messages}
                  transfers={transfers}
                  activeIp={activeIp}
                  isLoading={isChatLoading}
                />
                <ChatInput
                  activeIp={activeIp}
                  onSendMessage={sendMessage}
                  onSendClipboard={sendClipboardData}
                  onSendFile={sendSingleFile}
                  onSendBatchFiles={sendBatchFiles}
                />
              </>
            ) : (
              <div className="main-empty">
                <ChatWindow activeIp={null} />
              </div>
            )}
          </>
        )}

        {activeTab === 'groups' && (
          <GroupChat
            group={activeGroup}
            messages={groupMessages || []}
            onSendMessage={sendGroupMessage}
            onDeleteMessage={deleteGroupMessage}
            onInvite={inviteToGroup}
            onLeave={leaveGroup}
            selfIp={profile?.ip}
          />
        )}

        {activeTab === 'network' && (
          <NetworkGraph />
        )}

        {activeTab === 'admin' && (
          <AdminDashboard />
        )}
      </main>
    </div>
  );
}

export default App;
