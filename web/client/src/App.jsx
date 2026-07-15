import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Sidebar } from './components/Sidebar/Sidebar';
import { DeviceInfo } from './components/Header/DeviceInfo';
import { ChatWindow } from './components/Chat/ChatWindow';
import { ChatInput } from './components/Chat/ChatInput';
import { NetworkGraph } from './components/NetworkGraph/NetworkGraph';
import { GroupList } from './components/Groups/GroupList';
import { GroupChat } from './components/Groups/GroupChat';
import { AdminDashboard } from './components/Admin/AdminDashboard';
import { AdminLogin } from './components/Admin/AdminLogin';
import { Onboarding } from './components/Onboarding/Onboarding';
import { EnforcementPopup } from './components/common/EnforcementPopup';
import { ScriptWarningPopup } from './components/common/ScriptWarningPopup';
import { useDevices } from './hooks/useDevices';
import { useChat } from './hooks/useChat';
import { useTransfer } from './hooks/useTransfer';
import { useSocket, reRegisterSocket } from './hooks/useSocket';
import { useGroups } from './hooks/useGroups';
import { useAnomaly } from './hooks/useAnomaly';
import { useEnforcement } from './hooks/useEnforcement';
import { getProfile, login, register, checkAdmin, logout } from './services/api';
import { SettingsModal } from './components/common/SettingsModal';
import { MessageSquare, Users, Network, Settings, RefreshCw, LogOut, Settings2 } from 'lucide-react';
import './App.css';

function App() {
  const [activeIp, setActiveIp] = useState(null);
  const [activeTab, setActiveTab] = useState('chat');
  const [profile, setProfile] = useState(null);
  const [authState, setAuthState] = useState('loading');
  const [authError, setAuthError] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminAuthed, setAdminAuthed] = useState(false); // Admin portal login state
  const [unreadCounts, setUnreadCounts] = useState({});
  const [showSettings, setShowSettings] = useState(false);
  const [scriptWarning, setScriptWarning] = useState(null);
  const activeIpRef = useRef(activeIp);

  const { socket, isConnected } = useSocket();

  const { onlineDevices, offlineDevices, discoveredDevices, isLoading: isDevicesLoading, devices, refresh: refreshDevices } = useDevices();
  const { messages, isLoading: isChatLoading, sendMessage, sendClipboardData } = useChat(activeIp);
  const { transfers, sendSingleFile, sendBatchFiles, uploadStatus, clearUploadStatus } = useTransfer(activeIp);

  let groupHook = {};
  try {
    groupHook = useGroups();
  } catch {
    groupHook = { groups: [], activeGroupId: null, setActiveGroupId: () => {}, activeGroup: null, groupMessages: [], pendingInvites: [], createGroup: () => {}, sendGroupMessage: () => {}, deleteGroupMessage: () => {}, respondToInvite: () => {}, inviteToGroup: () => {}, leaveGroup: () => {} };
  }
  const { groups, activeGroupId, setActiveGroupId, activeGroup, groupMessages, pendingInvites, createGroup, sendGroupMessage, deleteGroupMessage, respondToInvite, inviteToGroup, leaveGroup } = groupHook;

  const { quarantineAlerts, mlOnline, scores } = useAnomaly();
  const enforcement = useEnforcement();

  const activeDevice = devices.find(d => d.ip === activeIp);

  // Check if current URL is /admin
  const isAdminRoute = window.location.pathname.startsWith('/admin');

  // Check admin session
  useEffect(() => {
    const token = sessionStorage.getItem('neuronode_admin_token');
    if (token) setAdminAuthed(true);
  }, []);

  // Auto-refresh devices every 30 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      refreshDevices();
    }, 30000);
    return () => clearInterval(interval);
  }, [refreshDevices]);

  // Keep ref in sync for socket handler
  useEffect(() => {
    activeIpRef.current = activeIp;
    if (activeIp) {
      setUnreadCounts(prev => {
        const next = { ...prev };
        delete next[activeIp];
        return next;
      });
    }
  }, [activeIp]);

  // Listen for incoming messages to track unreads + script warnings
  useEffect(() => {
    if (!socket) return;
    const handleUnreadMessage = (msg) => {
      if (!msg.isMine && msg.senderIp && msg.senderIp !== activeIpRef.current) {
        setUnreadCounts(prev => ({
          ...prev,
          [msg.senderIp]: (prev[msg.senderIp] || 0) + 1
        }));
      }
    };
    const handleScriptWarning = (data) => {
      setScriptWarning(data);
    };
    socket.on('chat:message', handleUnreadMessage);
    socket.on('script:report_prompt', handleScriptWarning);
    return () => {
      socket.off('chat:message', handleUnreadMessage);
      socket.off('script:report_prompt', handleScriptWarning);
    };
  }, [socket]);

  // Check auth state on mount
  useEffect(() => {
    const savedUsername = localStorage.getItem('neuronode_username');
    const savedAuthed = localStorage.getItem('neuronode_authed');

    if (savedUsername && savedAuthed) {
      getProfile(savedUsername)
        .then(p => {
          if (p && p.displayName) {
            setProfile(p);
            setAuthState('ready');
            checkAdmin().then(r => setIsAdmin(r.isAdmin)).catch(() => {});
          } else {
            setAuthState('login');
          }
        })
        .catch(() => setAuthState('login'));
    } else {
      setAuthState('register');
    }
  }, []);

  const handleRegister = async (username, color, password) => {
    setAuthError('');
    try {
      const result = await register(username, username, color, password);
      localStorage.setItem('neuronode_username', username);
      localStorage.setItem('neuronode_name', result.device.displayName);
      localStorage.setItem('neuronode_color', color);
      localStorage.setItem('neuronode_virtualIp', result.device.ip);
      localStorage.setItem('neuronode_authed', 'true');
      setProfile(result.device);
      setAuthState('ready');

      reRegisterSocket();
      checkAdmin().then(r => setIsAdmin(r.isAdmin)).catch(() => {});
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      if (msg.includes('already taken')) {
        setAuthState('login');
        setAuthError('Username already taken. Please login.');
      } else {
        setAuthError(msg);
      }
    }
  };

  const handleLogin = async (username, password) => {
    setAuthError('');
    try {
      const result = await login(username, password);
      localStorage.setItem('neuronode_username', username);
      localStorage.setItem('neuronode_name', result.device.displayName);
      localStorage.setItem('neuronode_color', result.device.avatarColor);
      localStorage.setItem('neuronode_virtualIp', result.device.ip);
      localStorage.setItem('neuronode_authed', 'true');
      setProfile(result.device);
      setAuthState('ready');

      reRegisterSocket();
      checkAdmin().then(r => setIsAdmin(r.isAdmin)).catch(() => {});
    } catch (err) {
      setAuthError(err.response?.data?.error || err.message);
    }
  };

  const handleSelectDevice = (ip) => {
    setActiveIp(ip);
    setUnreadCounts(prev => {
      const next = { ...prev };
      delete next[ip];
      return next;
    });
  };

  const handleRefresh = () => {
    refreshDevices();
  };

  // ─── ADMIN ROUTE ────────────────────────────────────────────────────────
  // If URL is /admin, show the admin portal (separate from main chat UI)
  if (isAdminRoute) {
    if (!adminAuthed) {
      return <AdminLogin onAuthenticated={() => setAdminAuthed(true)} />;
    }
    // Admin portal: Network Graph + Admin Dashboard with tabs
    return <AdminPortalView mlOnline={mlOnline} quarantineAlerts={quarantineAlerts} scores={scores} onlineDevices={onlineDevices} devices={devices} />;
  }

  // Regular user tabs: only Chat and Groups (no Network, no Admin)
  const tabs = [
    { id: 'chat', label: 'Chat', icon: <MessageSquare size={16} /> },
    { id: 'groups', label: 'Rooms', icon: <Users size={16} />, badge: pendingInvites?.length || null },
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
      {/* Enforcement Popup */}
      <EnforcementPopup
        tier={enforcement.tier}
        threatSummary={enforcement.threatSummary}
        cooldownRemaining={enforcement.cooldownRemaining}
        quarantineUntil={enforcement.quarantineUntil}
        slowChatUntil={enforcement.slowChatUntil}
        onDismiss={enforcement.dismissPopup}
      />

      {/* Script Warning Popup */}
      <ScriptWarningPopup
        data={scriptWarning}
        onDismiss={() => setScriptWarning(null)}
      />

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
                unreadCounts={unreadCounts}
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
            <button
              onClick={() => setShowSettings(true)}
              className="btn-icon"
              style={{ color: 'var(--text-muted)' }}
              title="Settings"
            >
              <Settings2 size={14} />
            </button>
            <button
              onClick={logout}
              className="btn-icon"
              style={{ color: 'var(--text-muted)' }}
              title="Logout"
            >
              <LogOut size={14} />
            </button>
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
                  activeDevice={activeDevice}
                  enforcement={enforcement}
                />
                <ChatInput
                  activeIp={activeIp}
                  activeDevice={activeDevice}
                  onSendMessage={sendMessage}
                  onSendClipboard={sendClipboardData}
                  onSendFile={sendSingleFile}
                  onSendBatchFiles={sendBatchFiles}
                  uploadStatus={uploadStatus}
                  onClearUploadStatus={clearUploadStatus}
                  enforcement={enforcement}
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
            enforcement={enforcement}
          />
        )}
      </main>

      {/* Settings Modal */}
      {showSettings && (
        <SettingsModal
          onClose={() => setShowSettings(false)}
          currentName={profile?.displayName || ''}
          currentColor={profile?.avatarColor || '#00F0FF'}
          onProfileUpdated={(name, color) => {
            setProfile(prev => ({ ...prev, displayName: name, avatarColor: color }));
          }}
        />
      )}
    </div>
  );
}

// ─── Admin Portal View (shown at /admin route) ─────────────────────────────

function AdminPortalView({ mlOnline, quarantineAlerts, scores, onlineDevices, devices }) {
  const [adminTab, setAdminTab] = useState('network');

  const handleLogout = () => {
    sessionStorage.removeItem('neuronode_admin_token');
    window.location.href = '/';
  };

  const handleResetEnforcement = async () => {
    try {
      await fetch('/api/admin/reset-enforcement', { method: 'POST' });
      alert('All enforcement states cleared.');
    } catch (e) {
      alert('Failed to reset enforcement.');
    }
  };

  return (
    <div className="app-container">
      <div className="app-sidebar glass-panel">
        <div className="tab-nav">
          <button
            className={`tab-btn ${adminTab === 'network' ? 'active' : ''}`}
            onClick={() => setAdminTab('network')}
            title="Network Graph"
          >
            <Network size={16} />
            <span className="tab-label">Network</span>
          </button>
          <button
            className={`tab-btn ${adminTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setAdminTab('dashboard')}
            title="Dashboard"
          >
            <Settings size={16} />
            <span className="tab-label">Dashboard</span>
          </button>
        </div>

        <div className="sidebar-content scrollbar-hide">
          <div className="network-sidebar-info">
            <div className="ai-status glass-panel">
              <div>
                <h4>AI Overwatcher</h4>
                <span className={mlOnline ? 'status-online' : 'status-offline'}>
                  {mlOnline ? 'Neural Network Active' : 'Rule-Based Detection'}
                </span>
              </div>
            </div>
            <div className="network-stats">
              <div className="stat">
                <span className="stat-value">{onlineDevices?.length || 0}</span>
                <span className="stat-label">Online</span>
              </div>
              <div className="stat">
                <span className="stat-value">{quarantineAlerts?.length || 0}</span>
                <span className="stat-label">Threats</span>
              </div>
              <div className="stat">
                <span className="stat-value">{devices?.length || 0}</span>
                <span className="stat-label">Peers</span>
              </div>
            </div>
            <button
              onClick={handleResetEnforcement}
              style={{
                width: '100%', padding: '8px', marginTop: 8,
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)',
                borderRadius: 6, color: '#fca5a5', fontSize: '0.75rem',
                cursor: 'pointer', fontFamily: 'var(--font-body)'
              }}
            >
              🔓 Reset All Enforcement
            </button>
          </div>
        </div>

        <div className="sidebar-footer">
          <div className="profile-info">
            <div className="profile-avatar" style={{ background: '#ef4444' }}>A</div>
            <div className="profile-details">
              <span className="profile-name">Admin Portal</span>
              <span className="profile-ip text-mono">Protected</span>
            </div>
            <button onClick={handleLogout} className="btn-icon" style={{ color: 'var(--text-muted)' }} title="Logout">
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </div>

      <main className="main-content">
        {adminTab === 'network' && <NetworkGraph />}
        {adminTab === 'dashboard' && <AdminDashboard />}
      </main>
    </div>
  );
}

export default App;
