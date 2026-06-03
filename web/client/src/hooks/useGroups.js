import { useState, useEffect, useCallback } from 'react';
import { getGroups, createGroup, getGroupMessages, sendGroupMessage, 
         deleteGroupMessage, getPendingInvites, respondToInvite,
         inviteToGroup, leaveGroup, getVirtualIp } from '../services/api';
import { useSocket } from './useSocket';

export const useGroups = () => {
  const [groups, setGroups] = useState([]);
  const [activeGroupId, setActiveGroupId] = useState(null);
  const [groupMessages, setGroupMessages] = useState([]);
  const [pendingInvites, setPendingInvites] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const { socket } = useSocket();

  // Fetch groups
  const fetchGroups = useCallback(async () => {
    try {
      const data = await getGroups();
      setGroups(data);
    } catch (err) {
      console.error('Failed to fetch groups:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Fetch pending invites
  const fetchInvites = useCallback(async () => {
    try {
      const data = await getPendingInvites();
      setPendingInvites(data);
    } catch (err) {
      console.error('Failed to fetch invites:', err);
    }
  }, []);

  // Load groups on mount
  useEffect(() => {
    fetchGroups();
    fetchInvites();
    const interval = setInterval(() => {
      fetchGroups();
      fetchInvites();
    }, 30000);
    return () => clearInterval(interval);
  }, [fetchGroups, fetchInvites]);

  // Load messages when active group changes
  useEffect(() => {
    if (!activeGroupId) {
      setGroupMessages([]);
      return;
    }
    let mounted = true;
    const load = async () => {
      try {
        const msgs = await getGroupMessages(activeGroupId);
        if (mounted) setGroupMessages(msgs);
      } catch (err) {
        console.error('Failed to load group messages:', err);
      }
    };
    load();
    return () => { mounted = false; };
  }, [activeGroupId]);

  // Socket events
  useEffect(() => {
    if (!socket) return;

    const handleGroupMessage = (msg) => {
      if (msg.groupId === activeGroupId) {
        setGroupMessages(prev => {
          if (prev.find(m => m.id === msg.id)) return prev;
          return [...prev, msg];
        });
      }
    };

    const handleGroupCreated = () => fetchGroups();
    const handleMemberJoined = () => fetchGroups();
    const handleMemberLeft = () => fetchGroups();
    const handleInvite = () => fetchInvites();
    const handleMessageDeleted = ({ messageId }) => {
      setGroupMessages(prev => prev.filter(m => m.id !== messageId));
    };

    // WP2: Reactive updates for group name changes and invites
    const handleGroupUpdated = () => fetchGroups();
    const handleGroupNameChanged = () => fetchGroups();
    const handleInviteReceived = () => fetchInvites();
    const handleProfileUpdated = () => fetchGroups(); // Refresh names in group member lists

    socket.on('group:message', handleGroupMessage);
    socket.on('group:created', handleGroupCreated);
    socket.on('group:member_joined', handleMemberJoined);
    socket.on('group:member_left', handleMemberLeft);
    socket.on('group:invite', handleInvite);
    socket.on('group:message_deleted', handleMessageDeleted);
    socket.on('group:updated', handleGroupUpdated);
    socket.on('group:name_changed', handleGroupNameChanged);
    socket.on('group:invite_received', handleInviteReceived);
    socket.on('device:profile_updated', handleProfileUpdated);

    return () => {
      socket.off('group:message', handleGroupMessage);
      socket.off('group:created', handleGroupCreated);
      socket.off('group:member_joined', handleMemberJoined);
      socket.off('group:member_left', handleMemberLeft);
      socket.off('group:invite', handleInvite);
      socket.off('group:message_deleted', handleMessageDeleted);
      socket.off('group:updated', handleGroupUpdated);
      socket.off('group:name_changed', handleGroupNameChanged);
      socket.off('group:invite_received', handleInviteReceived);
      socket.off('device:profile_updated', handleProfileUpdated);
    };
  }, [socket, activeGroupId, fetchGroups, fetchInvites]);

  // Actions
  const handleCreateGroup = useCallback(async (name, description) => {
    const result = await createGroup(name, description);
    await fetchGroups();
    return result;
  }, [fetchGroups]);

  const handleSendMessage = useCallback(async (text) => {
    if (!activeGroupId || !text.trim() || !socket) return;
    const virtualIp = getVirtualIp();
    // Send via Socket.IO for real-time delivery
    socket.emit('group:send', {
      virtualIp,
      groupId: activeGroupId,
      text: text.trim()
    });
  }, [activeGroupId, socket]);

  const handleDeleteMessage = useCallback(async (msgId) => {
    if (!activeGroupId) return;
    await deleteGroupMessage(activeGroupId, msgId);
    setGroupMessages(prev => prev.filter(m => m.id !== msgId));
  }, [activeGroupId]);

  const handleRespondInvite = useCallback(async (inviteId, accept) => {
    await respondToInvite(inviteId, accept);
    await fetchInvites();
    if (accept) await fetchGroups();
  }, [fetchInvites, fetchGroups]);

  const handleInvite = useCallback(async (groupId, deviceIp) => {
    return inviteToGroup(groupId, deviceIp);
  }, []);

  const handleLeave = useCallback(async (groupId) => {
    await leaveGroup(groupId);
    if (activeGroupId === groupId) setActiveGroupId(null);
    await fetchGroups();
  }, [activeGroupId, fetchGroups]);

  const activeGroup = groups.find(g => g.id === activeGroupId);

  return {
    groups,
    activeGroupId,
    setActiveGroupId,
    activeGroup,
    groupMessages,
    pendingInvites,
    isLoading,
    createGroup: handleCreateGroup,
    sendGroupMessage: handleSendMessage,
    deleteGroupMessage: handleDeleteMessage,
    respondToInvite: handleRespondInvite,
    inviteToGroup: handleInvite,
    leaveGroup: handleLeave,
    refresh: fetchGroups
  };
};
