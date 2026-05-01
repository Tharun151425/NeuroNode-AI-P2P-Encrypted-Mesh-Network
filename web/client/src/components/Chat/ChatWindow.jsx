import React, { useRef, useEffect } from 'react';
import './ChatWindow.css';
import { MessageBubble } from './MessageBubble';
import { EmptyState } from '../common/EmptyState';
import { Spinner } from '../common/Spinner';
import { ShieldAlert } from 'lucide-react';

export const ChatWindow = ({ messages, transfers, activeIp, isLoading }) => {
  const endRef = useRef(null);

  // Auto-scroll to bottom when messages change
  // Vercel practice: smooth scrolling shouldn't block main thread too much
  useEffect(() => {
    if (endRef.current) {
      endRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  if (!activeIp) {
    return (
      <div className="chat-window empty">
        <EmptyState 
          icon={<ShieldAlert size={48} />}
          title="No Node Selected"
          description="Select a node from the Active Mesh to establish a secure E2E connection."
        />
      </div>
    );
  }

  if (isLoading && messages.length === 0) {
    return (
      <div className="chat-window loading">
        <Spinner size={32} className="text-accent" />
      </div>
    );
  }

  return (
    <div className="chat-window scrollbar-hide">
      {messages.length === 0 ? (
        <EmptyState 
          icon={<ShieldAlert size={48} />}
          title="Secure Channel Established"
          description="Messages are E2E encrypted with AES-256-GCM. Keys are ephemeral and never stored."
        />
      ) : (
        <div className="messages-list">
          {messages.map(msg => (
            <MessageBubble 
              key={msg.id} 
              message={msg} 
              transfers={transfers}
              activeIp={activeIp}
            />
          ))}
          <div ref={endRef} />
        </div>
      )}
    </div>
  );
};
