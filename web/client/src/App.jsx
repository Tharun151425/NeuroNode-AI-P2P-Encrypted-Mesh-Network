import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar/Sidebar';
import { DeviceInfo } from './components/Header/DeviceInfo';
import { ChatWindow } from './components/Chat/ChatWindow';
import { ChatInput } from './components/Chat/ChatInput';
import { NetworkGraph } from './components/NetworkGraph/NetworkGraph';
import { GroupList } from './components/Groups/GroupList';
import { GroupChat } from './components/Groups/GroupChat';
import { Onboarding } from './components/Onboarding/Onboarding';
import { useDevices } from './hooks/useDevices';
import { useChat } from './hooks/useChat';
import { useTransfer } from './hooks/useTransfer';
import { useSocket } from './hooks/useSocket';
import { useGroups } from './hooks/useGroups';
import { useAnomaly } from './hooks/useAnomaly';
import { getProfile, updateProfile, connectToPeer } from './services/api';
import { MessageSquare, Users, Network, Shield } from 'lucide-react';
import './App.css';

function App() {
  const [activeIp, setActiveIp] = useState(null);
  const [activeTab, setActiveTab] = useState('chat');
  const [profile, setProfile] = useState(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [isReady, setIsReady] = useState(false);

  useSocket();

  const { onlineDevices, offlineDevices, discoveredDevices, isLoading: isDevicesLoading, devices } = useDevices();
  const { messages, isLoading: isChatLoading, sendMessage, sendClipboardData } = useChat(activeIp);
  const { transfers, sendSingleFile, sendBatchFiles } = useTransfer(activeIp);
  const {
    groups, activeGroupId, setActiveGroupId, activeGroup,
    groupMessages, pendingInvites,
    createGroup, sendGroupMessage, deleteGroupMessage,
    respondToInvite, inviteToGroup, leaveGroup
  } = useGroups();
  const { quarantineAlerts, mlOnline } = useAnomaly();

  const activeDevice = devices.find(d => d.ip === activeIp);

  // Check if user has set up their identity
  useEffect(() => {
    const savedName = localStorage.getItem('neuronode_name');
    const savedColor = localStorage.getItem('neuronode_color');

    getProfile()
      .then(p => {
        setProfile(p);
        if (savedName && savedColor) {
          // Re-apply saved profile on reload
          updateProfile(savedName, savedColor).catch(() => {});
          setProfile(prev => ({ ...prev, displayName: savedName, avatarColor: savedColor }));
          setIsReady(true);
        } else if (p.displayName && p.displayName !== p.hostname) {
          // Server already has a name set
          localStorage.setItem('neuronode_name', p.displayName);
          localStorage.setItem('neuronode_color', p.avatarColor || '#00F0FF');
          setIsReady(true);
        } else {
          // First time — show onboarding
          setShowOnboarding(true);
          setIsReady(true);
        }
      })
      .catch(() => {
        setShowOnboarding(true);
        setIsReady(true);
      });
  }, []);

  const handleOnboardingComplete = (data) => {
    setProfile(prev => ({ ...prev, ...data }));
    setShowOnboarding(false);
  };

  const handleSelectDevice = async (ip) => {
    setActiveIp(ip);
    // Auto-connect via TCP if not already connected
    const dev = devices.find(d => d.ip === ip);
    if (dev && !dev.connected && !dev.isSelf) {
      try {
        await connectToPeer(ip);
      } catch (err) {
        console.warn('Auto-connect failed:', err.message);
      }
    }
  };

  const tabs = [
    { id: 'chat', label: 'Chat', icon: <MessageSquare size={16} /> },
    { id: 'groups', label: 'Rooms', icon: <Users size={16} />, badge: pendingInvites.length || null },
    { id: 'network', label: 'Network', icon: <Network size={16} /> },
  ];

  if (!isReady) return null;

  return (
    <div className="app-container">
      {/* Onboarding */}
      {showOnboarding && (
        <Onboarding ip={profile?.ip} onComplete={handleOnboardingComplete} />
      )}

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
            <Sidebar
              onlineDevices={onlineDevices}
              offlineDevices={offlineDevices}
              discoveredDevices={discoveredDevices}
              activeIp={activeIp}
              onSelectDevice={handleSelectDevice}
              isLoading={isDevicesLoading}
            />
          )}
          {activeTab === 'groups' && (
            <GroupList
              groups={groups}
              activeGroupId={activeGroupId}
              onSelectGroup={setActiveGroupId}
              onCreateGroup={createGroup}
              pendingInvites={pendingInvites}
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
              {(profile?.displayName || profile?.hostname || '?').charAt(0).toUpperCase()}
            </div>
            <div className="profile-details">
              <span className="profile-name">{profile?.displayName || profile?.hostname || 'Loading...'}</span>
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
            messages={groupMessages}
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
      </main>
    </div>
  );
}

export default App;
