import { useState, useEffect, useCallback } from 'react';
import { getChatHistory, sendChat, sendClipboard } from '../services/api';
import { useSocket } from './useSocket';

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
          setMessages(history);
        }
      } catch (err) {
        console.error('Error loading chat history:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    loadHistory();

    return () => {
      isMounted = false;
    };
  }, [activeIp]);

  // Real-time events
  useEffect(() => {
    if (!socket || !activeIp) return;

    const handleChatMessage = (rawMsg) => {
      // Normalize backend event properties to match DB schema/frontend expectations
      const msg = {
        id: rawMsg.dbId || rawMsg.id,
        text: rawMsg.text || rawMsg.content,
        type: rawMsg.type,
        timestamp: rawMsg.timestamp,
        senderIp: rawMsg.from || rawMsg.senderIp,
        isMine: rawMsg.isMine || false
      };

      // Only append if it belongs to the current conversation
      if (msg.senderIp === activeIp || msg.isMine) {
        setMessages(prev => {
          if (prev.find(m => m.id === msg.id)) return prev;
          return [...prev, msg].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
        });
      }
    };

    socket.on('chat:message', handleChatMessage);

    return () => {
      socket.off('chat:message', handleChatMessage);
    };
  }, [socket, activeIp]);

  const sendMessage = useCallback(async (text) => {
    if (!activeIp || !text.trim()) return;
    try {
      await sendChat(activeIp, text);
      // The backend Socket.IO will broadcast the chat:message back to us
    } catch (err) {
      console.error('Error sending chat:', err);
      throw err;
    }
  }, [activeIp]);

  const sendClipboardData = useCallback(async (text) => {
    if (!activeIp || !text) return;
    try {
      await sendClipboard(activeIp, text);
    } catch (err) {
      console.error('Error sending clipboard:', err);
      throw err;
    }
  }, [activeIp]);

  return { messages, isLoading, sendMessage, sendClipboardData };
};
