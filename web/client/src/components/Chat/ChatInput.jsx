import React, { useState, useRef, useEffect } from 'react';
import './ChatInput.css';
import { FileUploadStatus } from './FileUploadStatus';
import { Paperclip, Send, ClipboardPaste, EyeOff, Clock, X } from 'lucide-react';

const EXPIRY_OPTIONS = [
  { label: 'No expiry', value: 0 },
  { label: '2 hours', value: 7200 },
  { label: '12 hours', value: 43200 },
  { label: '1 day', value: 86400 },
  { label: '3 days', value: 259200 },
  { label: '1 week', value: 604800 },
];

export const ChatInput = ({ activeIp, onSendMessage, onSendClipboard, onSendFile, onSendBatchFiles, uploadStatus, onClearUploadStatus }) => {
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSpoiler, setIsSpoiler] = useState(false);
  const [expiresIn, setExpiresIn] = useState(0);
  const [showExpiry, setShowExpiry] = useState(false);
  const [pendingFiles, setPendingFiles] = useState([]);
  const fileInputRef = useRef(null);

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
      await onSendMessage(text, { isSpoiler, expiresIn: expiresIn || null });
      setText('');
      setIsSpoiler(false);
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
    } finally {
      setIsSending(false);
    }
  };

  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setPendingFiles(prev => [...prev, ...files]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const removePendingFile = (index) => {
    setPendingFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleSendFiles = async () => {
    if (pendingFiles.length === 0 || isSending || !activeIp) return;
    setIsSending(true);
    try {
      if (pendingFiles.length === 1) {
        await onSendFile(pendingFiles[0]);
      } else {
        await onSendBatchFiles(pendingFiles);
      }
      setPendingFiles([]);
    } catch (err) {
      console.error('File send error:', err);
    } finally {
      setIsSending(false);
    }
  };

  if (!activeIp) return null;

  return (
    <div className="chat-input-container glass-panel">
      {/* File upload status indicator */}
      <FileUploadStatus status={uploadStatus} onDismiss={onClearUploadStatus} />
      {/* Pending files preview */}
      {pendingFiles.length > 0 && (
        <div className="pending-files">
          {pendingFiles.map((file, i) => (
            <div key={i} className="pending-file-item">
              <span className="pending-file-name">{file.name}</span>
              <span className="pending-file-size">{(file.size / 1024).toFixed(1)} KB</span>
              <button onClick={() => removePendingFile(i)} className="pending-file-remove">
                <X size={12} />
              </button>
            </div>
          ))}
          <button className="btn-send-files" onClick={handleSendFiles} disabled={isSending}>
            Send {pendingFiles.length} file{pendingFiles.length > 1 ? 's' : ''}
          </button>
        </div>
      )}

      {/* Options bar */}
      {(isSpoiler || expiresIn > 0) && (
        <div className="input-options-bar">
          {isSpoiler && <span className="option-tag"><EyeOff size={12} /> Spoiler</span>}
          {expiresIn > 0 && <span className="option-tag"><Clock size={12} /> {EXPIRY_OPTIONS.find(o => o.value === expiresIn)?.label}</span>}
        </div>
      )}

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
          onChange={handleFileSelect}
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

        <button
          type="button"
          className={`btn-icon ${isSpoiler ? 'text-accent' : 'text-muted'}`}
          onClick={() => setIsSpoiler(!isSpoiler)}
          title="Mark as spoiler"
        >
          <EyeOff size={18} />
        </button>

        <button
          type="button"
          className={`btn-icon ${expiresIn > 0 ? 'text-accent' : 'text-muted'}`}
          onClick={() => setShowExpiry(!showExpiry)}
          title="Set message expiry"
        >
          <Clock size={18} />
        </button>

        {showExpiry && (
          <div className="expiry-dropdown">
            {EXPIRY_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                className={`expiry-option ${expiresIn === opt.value ? 'active' : ''}`}
                onClick={() => { setExpiresIn(opt.value); setShowExpiry(false); }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <textarea
          id="chat-input-textarea"
          className="chat-textarea scrollbar-hide"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type a message..."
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
