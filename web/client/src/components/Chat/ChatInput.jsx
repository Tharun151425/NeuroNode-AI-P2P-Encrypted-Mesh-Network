import React, { useState, useRef, useEffect } from 'react';
import './ChatInput.css';
import { Paperclip, Send, ClipboardPaste } from 'lucide-react';

export const ChatInput = ({ activeIp, onSendMessage, onSendClipboard, onSendFile, onSendBatchFiles }) => {
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const fileInputRef = useRef(null);

  // Focus input when activeIp changes
  useEffect(() => {
    if (activeIp) {
      document.getElementById('chat-input-textarea')?.focus();
    }
  }, [activeIp]);

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!text.trim() || isSending || !activeIp) return;

    setIsSending(true);
    try {
      await onSendMessage(text);
      setText('');
    } catch (err) {
      console.error('Send error:', err);
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleClipboard = async () => {
    if (isSending || !activeIp) return;
    try {
      const clipboardText = await navigator.clipboard.readText();
      if (clipboardText) {
        setIsSending(true);
        await onSendClipboard(clipboardText);
      }
    } catch (err) {
      console.error('Clipboard read failed:', err);
      // Fallback or alert could be added here
    } finally {
      setIsSending(false);
    }
  };

  const handleFileChange = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0 || isSending || !activeIp) return;

    setIsSending(true);
    try {
      if (files.length === 1) {
        await onSendFile(files[0]);
      } else {
        await onSendBatchFiles(files);
      }
      // Reset input
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      console.error('File send error:', err);
    } finally {
      setIsSending(false);
    }
  };

  if (!activeIp) return null;

  return (
    <div className="chat-input-container glass-panel">
      <form onSubmit={handleSubmit} className="chat-form">
        <button 
          type="button" 
          className="btn-icon text-muted" 
          onClick={() => fileInputRef.current?.click()}
          disabled={isSending}
          title="Attach files"
        >
          <Paperclip size={20} />
        </button>
        <input 
          type="file" 
          multiple 
          ref={fileInputRef} 
          style={{ display: 'none' }} 
          onChange={handleFileChange}
        />
        
        <button 
          type="button" 
          className="btn-icon text-muted" 
          onClick={handleClipboard}
          disabled={isSending}
          title="Send clipboard text"
        >
          <ClipboardPaste size={20} />
        </button>

        <textarea
          id="chat-input-textarea"
          className="chat-textarea scrollbar-hide"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Enter command/message..."
          disabled={isSending}
          rows={1}
        />

        <button 
          type="submit" 
          className="btn-send glass-interactive" 
          disabled={!text.trim() || isSending}
          title="Send message"
        >
          <Send size={18} />
        </button>
      </form>
    </div>
  );
};
