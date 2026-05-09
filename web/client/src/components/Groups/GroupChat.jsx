import React, { useState, useRef, useEffect } from 'react';
import { Send, Trash2, UserPlus, LogOut, Users } from 'lucide-react';
import './Groups.css';

export const GroupChat = ({
  group,
  messages,
  onSendMessage,
  onDeleteMessage,
  onInvite,
  onLeave,
  selfIp
}) => {
  const [text, setText] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [inviteIp, setInviteIp] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSendMessage(text.trim());
    setText('');
  };

  const handleInvite = async (e) => {
    e.preventDefault();
    if (!inviteIp.trim()) return;
    try {
      await onInvite(group.id, inviteIp.trim());
      setInviteIp('');
      setShowInvite(false);
    } catch (err) {
      console.error('Invite failed:', err);
    }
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
          <button className="btn-icon" onClick={() => setShowInvite(!showInvite)} title="Invite">
            <UserPlus size={16} />
          </button>
          <button className="btn-icon btn-danger" onClick={() => onLeave(group.id)} title="Leave">
            <LogOut size={16} />
          </button>
        </div>
      </div>

      {/* Invite Form */}
      {showInvite && (
        <form className="invite-form glass-panel" onSubmit={handleInvite}>
          <input
            type="text"
            placeholder="Enter device IP to invite..."
            value={inviteIp}
            onChange={e => setInviteIp(e.target.value)}
            className="input-glass"
            autoFocus
          />
          <button type="submit" className="btn-primary btn-sm">Send Invite</button>
        </form>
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
      <form className="group-input glass-panel" onSubmit={handleSend}>
        <input
          type="text"
          placeholder={`Message #${group.name}...`}
          value={text}
          onChange={e => setText(e.target.value)}
          className="input-glass"
          maxLength={2000}
        />
        <button type="submit" className="btn-send" disabled={!text.trim()}>
          <Send size={16} />
        </button>
      </form>
    </div>
  );
};
