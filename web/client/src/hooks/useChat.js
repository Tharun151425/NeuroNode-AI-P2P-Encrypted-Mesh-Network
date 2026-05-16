import { useState, useEffect, useCallback } from 'react';
import { getChatHistory } from '../services/api';
import { useSocket } from './useSocket';
import { getClientId } from '../services/api';

export const useChat = (activeIp) => {
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const { socket } = useSocket();

  // Load history when activeIp changes
  useEffect(() => {
    let isMounted = true;

    const loadHistory = async () => {
      if (!activeIp) {
        setMessages([]);
        return;
      }

      setIsLoading(true);
      try {
        const history = await getChatHistory(activeIp);
        if (isMounted) {
          setMessages(Array.isArray(history) ? history : []);
        }
      } catch (err) {
        console.error('Error loading chat history:', err);
        if (isMounted) setMessages([]);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadHistory();
    return () => { isMounted = false; };
  }, [activeIp]);

  // Real-time events
  useEffect(() => {
    if (!socket || !activeIp) return;

    const handleChatMessage = (rawMsg) => {
      const msg = {
        id: rawMsg.id,
        text: rawMsg.text,
        type: rawMsg.type || 'chat',
        timestamp: rawMsg.timestamp,
        senderIp: rawMsg.senderIp,
        senderName: rawMsg.senderName,
        isMine: rawMsg.isMine || false,
        edited: rawMsg.edited || false,
        editedAt: rawMsg.editedAt,
        isSpoiler: rawMsg.isSpoiler || false,
        expiresAt: rawMsg.expiresAt
      };

      // Only append if it belongs to the current conversation
      if (msg.senderIp === activeIp || msg.isMine) {
        setMessages(prev => {
          if (prev.find(m => m.id === msg.id)) return prev;
          return [...prev, msg].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        });
      }
    };

    const handleChatEdited = ({ id, text, editedAt }) => {
      setMessages(prev => prev.map(m =>
        m.id === id ? { ...m, text, edited: true, editedAt } : m
      ));
    };

    const handleChatDeleted = ({ id }) => {
      setMessages(prev => prev.filter(m => m.id !== id));
    };

    socket.on('chat:message', handleChatMessage);
    socket.on('chat:edited', handleChatEdited);
    socket.on('chat:deleted', handleChatDeleted);

    return () => {
      socket.off('chat:message', handleChatMessage);
      socket.off('chat:edited', handleChatEdited);
      socket.off('chat:deleted', handleChatDeleted);
    };
  }, [socket, activeIp]);

  // Send message via Socket.IO (not HTTP)
  const sendMessage = useCallback(async (text, options = {}) => {
    if (!activeIp || !text.trim() || !socket) return;
    const clientId = getClientId();
    socket.emit('chat:send', {
      clientId,
      targetIp: activeIp,
      text: text.trim(),
      type: options.type || 'chat',
      isSpoiler: options.isSpoiler || false,
      expiresIn: options.expiresIn || null
    });
  }, [activeIp, socket]);

  const sendClipboardData = useCallback(async (text) => {
    if (!activeIp || !text || !socket) return;
    const clientId = getClientId();
    socket.emit('chat:send', {
      clientId,
      targetIp: activeIp,
      text,
      type: 'clipboard'
    });
  }, [activeIp, socket]);

  return { messages, isLoading, sendMessage, sendClipboardData };
};
