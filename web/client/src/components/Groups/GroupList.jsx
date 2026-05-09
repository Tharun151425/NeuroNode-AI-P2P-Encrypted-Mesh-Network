import React, { useState } from 'react';
import { Users, Plus, Mail, ChevronRight, Hash } from 'lucide-react';
import './Groups.css';

export const GroupList = ({ 
  groups, 
  activeGroupId, 
  onSelectGroup, 
  onCreateGroup,
  pendingInvites,
  onRespondInvite 
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      await onCreateGroup(newName.trim(), newDesc.trim());
      setNewName('');
      setNewDesc('');
      setShowCreate(false);
    } catch (err) {
      console.error('Create group failed:', err);
    }
  };

  return (
    <div className="group-list">
      <div className="group-list-header">
        <h3><Hash size={14} /> Rooms</h3>
        <button className="btn-icon" onClick={() => setShowCreate(!showCreate)} title="Create Room">
          <Plus size={16} />
        </button>
      </div>

      {/* Create Group Form */}
      {showCreate && (
        <form className="create-group-form glass-panel" onSubmit={handleCreate}>
          <input
            type="text"
            placeholder="Room name..."
            value={newName}
            onChange={e => setNewName(e.target.value)}
            className="input-glass"
            maxLength={30}
            autoFocus
          />
          <input
            type="text"
            placeholder="Description (optional)"
            value={newDesc}
            onChange={e => setNewDesc(e.target.value)}
            className="input-glass"
            maxLength={100}
          />
          <div className="form-actions">
            <button type="button" className="btn-ghost" onClick={() => setShowCreate(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={!newName.trim()}>Create</button>
          </div>
        </form>
      )}

      {/* Pending Invites */}
      {pendingInvites.length > 0 && (
        <div className="invites-section">
          <h4 className="section-label"><Mail size={12} /> Invites ({pendingInvites.length})</h4>
          {pendingInvites.map(invite => (
            <div key={invite.id} className="invite-card glass-interactive">
              <div className="invite-info">
                <span className="invite-group">{invite.group?.name}</span>
                <span className="invite-from">from {invite.fromDevice?.displayName || invite.fromDevice?.ip}</span>
              </div>
              <div className="invite-actions">
                <button className="btn-sm btn-accept" onClick={() => onRespondInvite(invite.id, true)}>Join</button>
                <button className="btn-sm btn-reject" onClick={() => onRespondInvite(invite.id, false)}>✕</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Group List */}
      <div className="group-items">
        {groups.length === 0 ? (
          <div className="empty-groups">
            <Users size={20} />
            <p>No rooms yet</p>
            <span>Create a room to start chatting</span>
          </div>
        ) : (
          groups.map(group => (
            <div
              key={group.id}
              className={`group-card glass-interactive ${activeGroupId === group.id ? 'active' : ''}`}
              onClick={() => onSelectGroup(group.id)}
            >
              <div 
                className="group-avatar" 
                style={{ background: group.avatarColor || '#7000FF' }}
              >
                {group.name.charAt(0).toUpperCase()}
              </div>
              <div className="group-info">
                <h4>{group.name}</h4>
                <span className="group-meta">
                  {group.members?.length || 0} members
                  {group._count?.messages > 0 && ` · ${group._count.messages} msgs`}
                </span>
              </div>
              <ChevronRight size={14} className="group-arrow" />
            </div>
          ))
        )}
      </div>
    </div>
  );
};
