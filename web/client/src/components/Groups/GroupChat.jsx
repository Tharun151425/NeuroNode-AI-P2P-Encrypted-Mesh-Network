import React, { useState, useRef, useEffect } from 'react';
import { Send, Trash2, UserPlus, LogOut, Users, Edit3, UserMinus, Search, Shield } from 'lucide-react';
import { renameGroup, kickMember, searchUsers } from '../../services/api';
import './Groups.css';

export const GroupChat = ({
  group,
  messages,
  onSendMessage,
  onDeleteMessage,
  onInvite,
  onLeave,
  selfIp,
  enforcement
}) => {
  const [text, setText] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [showRename, setShowRename] = useState(false);
  const [inviteIp, setInviteIp] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [actionMessage, setActionMessage] = useState(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Search users as they type
  useEffect(() => {
    if (searchQuery.length < 2) { setSearchResults([]); return; }
    const timer = setTimeout(async () => {
      try {
        const results = await searchUsers(searchQuery);
        setSearchResults(results);
      } catch { setSearchResults([]); }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Enforcement state
  const isBlocked = enforcement?.blacklisted || enforcement?.isQuarantined;
  const isSlowChat = enforcement?.tier === 3 || enforcement?.slowChatUntil != null;
  const serverCooldown = enforcement?.cooldownRemaining || 0;
  
  const [localCooldown, setLocalCooldown] = useState(0);

  useEffect(() => {
    if (serverCooldown > 0) setLocalCooldown(serverCooldown);
  }, [serverCooldown]);

  useEffect(() => {
    let timer;
    if (localCooldown > 0) {
      timer = setInterval(() => setLocalCooldown(c => Math.max(0, c - 1)), 1000);
    }
    return () => clearInterval(timer);
  }, [localCooldown]);

  const activeCooldown = localCooldown > 0 ? localCooldown : 0;
  const isInputDisabled = isBlocked || (isSlowChat && activeCooldown > 0);

  const handleSend = (e) => {
    e.preventDefault();
    if (!text.trim() || isInputDisabled) return;
    onSendMessage(text.trim());
    setText('');
    if (isSlowChat) setLocalCooldown(30);
  };

  const handleInvite = async (e) => {
    e.preventDefault();
    const ip = inviteIp.trim();
    if (!ip) return;
    try {
      await onInvite(group.id, ip);
      setInviteIp('');
      setSearchQuery('');
      setSearchResults([]);
      setShowInvite(false);
      showFeedback('Invite sent!', 'success');
    } catch (err) {
      showFeedback(err.response?.data?.error || 'Invite failed', 'error');
    }
  };

  const handleInviteFromSearch = async (ip) => {
    try {
      await onInvite(group.id, ip);
      setSearchQuery('');
      setSearchResults([]);
      showFeedback('Invite sent!', 'success');
    } catch (err) {
      showFeedback(err.response?.data?.error || 'Invite failed', 'error');
    }
  };

  const handleRename = async (e) => {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    try {
      await renameGroup(group.id, newGroupName.trim());
      setShowRename(false);
      setNewGroupName('');
      showFeedback('Group renamed!', 'success');
    } catch (err) {
      showFeedback(err.response?.data?.error || 'Rename failed', 'error');
    }
  };

  const handleKick = async (memberIp) => {
    if (!confirm(`Remove this member from the group?`)) return;
    try {
      await kickMember(group.id, memberIp);
      showFeedback('Member removed', 'success');
    } catch (err) {
      showFeedback(err.response?.data?.error || 'Kick failed', 'error');
    }
  };

  const showFeedback = (text, type) => {
    setActionMessage({ text, type });
    setTimeout(() => setActionMessage(null), 3000);
  };

  if (!group) {
    return (
      <div className="group-chat-empty">
        <Users size={48} strokeWidth={1} />
        <h3>Select a Room</h3>
        <p>Choose a room from the sidebar or create a new one</p>
      </div>
    );
  }

  const isAdmin = group.members?.some(m => m.device?.ip === selfIp && m.role === 'admin');

  return (
    <div className="group-chat">
      {/* Header */}
      <div className="group-chat-header glass-panel">
        <div 
          className="group-avatar-sm" 
          style={{ background: group.avatarColor || '#7000FF' }}
        >
          {group.name.charAt(0).toUpperCase()}
        </div>
        <div className="header-info">
          <h3>{group.name}</h3>
          <span className="header-meta">{group.members?.length} members{group.description ? ` · ${group.description}` : ''}</span>
        </div>
        <div className="header-actions">
          {isAdmin && (
            <button className="btn-icon" onClick={() => { setShowRename(!showRename); setNewGroupName(group.name); }} title="Rename">
              <Edit3 size={16} />
            </button>
          )}
          <button className="btn-icon" onClick={() => setShowMembers(!showMembers)} title="Members">
            <Users size={16} />
          </button>
          <button className="btn-icon" onClick={() => setShowInvite(!showInvite)} title="Invite">
            <UserPlus size={16} />
          </button>
          <button className="btn-icon btn-danger" onClick={() => onLeave(group.id)} title="Leave">
            <LogOut size={16} />
          </button>
        </div>
      </div>

      {/* Feedback message */}
      {actionMessage && (
        <div className={`group-feedback ${actionMessage.type}`}>
          {actionMessage.text}
        </div>
      )}

      {/* Rename Form */}
      {showRename && isAdmin && (
        <form className="invite-form glass-panel" onSubmit={handleRename}>
          <input
            type="text"
            placeholder="New group name..."
            value={newGroupName}
            onChange={e => setNewGroupName(e.target.value)}
            className="input-glass"
            maxLength={30}
            autoFocus
          />
          <button type="submit" className="btn-primary btn-sm" disabled={!newGroupName.trim()}>Rename</button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setShowRename(false)}>Cancel</button>
        </form>
      )}

      {/* Members Panel */}
      {showMembers && (
        <div className="members-panel glass-panel">
          <h4>Members ({group.members?.length})</h4>
          <div className="members-list">
            {group.members?.map(m => (
              <div key={m.device?.ip || m.id} className="member-row">
                <div className="member-avatar" style={{ background: m.device?.avatarColor || '#666' }}>
                  {(m.device?.displayName || m.device?.ip || '?').charAt(0).toUpperCase()}
                </div>
                <div className="member-info">
                  <span className="member-name">{m.device?.displayName || m.device?.ip}</span>
                  {m.role === 'admin' && <span className="admin-badge"><Shield size={10} /> Admin</span>}
                </div>
                {isAdmin && m.device?.ip !== selfIp && m.role !== 'admin' && (
                  <button className="btn-icon btn-danger-sm" onClick={() => handleKick(m.device?.ip)} title="Remove">
                    <UserMinus size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Invite Form */}
      {showInvite && (
        <div className="invite-form glass-panel">
          <form onSubmit={handleInvite} style={{ display: 'flex', gap: '8px', width: '100%' }}>
            <input
              type="text"
              placeholder="Enter device IP to invite..."
              value={inviteIp}
              onChange={e => setInviteIp(e.target.value)}
              className="input-glass"
              style={{ flex: 1 }}
            />
            <button type="submit" className="btn-primary btn-sm">Send</button>
          </form>
          {/* Search by name */}
          <div style={{ marginTop: '8px', width: '100%' }}>
            <div className="search-box">
              <Search size={14} />
              <input
                type="text"
                placeholder="Or search by name..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="input-glass"
                style={{ flex: 1, border: 'none', background: 'none', padding: '4px 0' }}
              />
            </div>
            {searchResults.length > 0 && (
              <div className="search-results">
                {searchResults.map(u => (
                  <div key={u.ip} className="search-result-item glass-interactive" onClick={() => handleInviteFromSearch(u.ip)}>
                    <div className="member-avatar" style={{ background: u.avatarColor || '#666', width: 24, height: 24, fontSize: 11 }}>
                      {(u.displayName || u.ip).charAt(0).toUpperCase()}
                    </div>
                    <span>{u.displayName || u.ip}</span>
                    <span className="text-muted text-mono" style={{ fontSize: 10, marginLeft: 'auto' }}>{u.ip}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="group-messages scrollbar-hide">
        {messages.map(msg => (
          <div key={msg.id} className={`group-msg ${msg.type === 'system' ? 'system-msg' : ''} ${msg.isMine ? 'mine' : ''}`}>
            {msg.type === 'system' ? (
              <div className="system-text">{msg.text}</div>
            ) : (
              <>
                <div className="msg-header">
                  <span className="msg-sender">
                    {msg.fromDevice?.displayName || msg.fromDevice?.hostname || msg.fromDevice?.ip || 'Unknown'}
                  </span>
                  <span className="msg-time">
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                  {isAdmin && !msg.isMine && (
                    <button className="btn-delete" onClick={() => onDeleteMessage(msg.id)} title="Delete">
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                <div className="msg-text">{msg.text}</div>
              </>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      {isBlocked && (
        <div className="group-input glass-panel" style={{ background: 'rgba(239,68,68,0.1)', color: '#fca5a5', padding: '12px', textAlign: 'center' }}>
          <Shield size={16} style={{ display: 'inline', marginRight: 8, verticalAlign: 'middle' }} />
          <span>{enforcement?.blacklisted ? 'You are blacklisted — chat disabled' : 'Account quarantined — chat disabled'}</span>
        </div>
      )}
      {!isBlocked && isSlowChat && (
        <div className="group-input glass-panel" style={{ background: 'rgba(245,158,11,0.1)', color: '#fbbf24', padding: '8px 12px', fontSize: '0.8rem', textAlign: 'center' }}>
          <span>⚠️ Your account is restricted. Slow Chat Mode: 1 message per 30s.</span>
        </div>
      )}

      <form className="group-input glass-panel" onSubmit={handleSend}>
        <input
          type="text"
          placeholder={isBlocked ? "Chat disabled" : (isSlowChat && activeCooldown > 0) ? `Slow mode: wait ${activeCooldown}s...` : `Message #${group.name}...`}
          value={text}
          onChange={e => setText(e.target.value)}
          className="input-glass"
          maxLength={2000}
          disabled={isInputDisabled}
        />
        <button type="submit" className="btn-send" disabled={!text.trim() || isInputDisabled}>
          <Send size={16} />
        </button>
      </form>
    </div>
  );
};
