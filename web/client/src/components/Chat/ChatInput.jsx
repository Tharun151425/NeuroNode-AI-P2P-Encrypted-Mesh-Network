import React, { useState, useRef, useEffect } from 'react';
import './ChatInput.css';
import { FileUploadStatus } from './FileUploadStatus';
import { Paperclip, Send, ClipboardPaste, EyeOff, Clock, X, Lock, AlertTriangle } from 'lucide-react';

const EXPIRY_OPTIONS = [
  { label: 'No expiry', value: 0 },
  { label: '2 hours', value: 7200 },
  { label: '12 hours', value: 43200 },
  { label: '1 day', value: 86400 },
  { label: '3 days', value: 259200 },
  { label: '1 week', value: 604800 },
];

export const ChatInput = ({ activeIp, activeDevice, onSendMessage, onSendClipboard, onSendFile, onSendBatchFiles, uploadStatus, onClearUploadStatus, enforcement }) => {
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isSpoiler, setIsSpoiler] = useState(false);
  const [expiresIn, setExpiresIn] = useState(0);
  const [showExpiry, setShowExpiry] = useState(false);
  const [pendingFiles, setPendingFiles] = useState([]);
  const fileInputRef = useRef(null);

  // Enforcement state
  const isBlocked = enforcement?.blacklisted || enforcement?.isQuarantined || activeDevice?.isQuarantined;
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
  const isInputDisabled = isSending || isBlocked || (isSlowChat && activeCooldown > 0);

  useEffect(() => {
    if (activeIp && !isBlocked) {
      document.getElementById('chat-input-textarea')?.focus();
    }
  }, [activeIp, isBlocked]);

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (!text.trim() || isInputDisabled || !activeIp) return;

    setIsSending(true);
    try {
      await onSendMessage(text, { isSpoiler, expiresIn: expiresIn || null });
      setText('');
      setIsSpoiler(false);
      if (isSlowChat) setLocalCooldown(30);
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
    if (isSending || !activeIp || isBlocked) return;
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
    if (pendingFiles.length === 0 || isInputDisabled || !activeIp) return;
    setIsSending(true);
    try {
      if (pendingFiles.length === 1) {
        await onSendFile(pendingFiles[0]);
      } else {
        await onSendBatchFiles(pendingFiles);
      }
      setPendingFiles([]);
      if (isSlowChat) setLocalCooldown(30);
    } catch (err) {
      console.error('File send error:', err);
    } finally {
      setIsSending(false);
    }
  };

  if (!activeIp) return null;

  return (
    <div className="chat-input-container glass-panel">
      {/* Enforcement banner */}
      {isBlocked && (
        <div className="enforcement-input-banner" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 6, padding: '8px 12px', margin: '0 0 6px', display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', color: '#fca5a5' }}>
          <Lock size={14} />
          <span>
            {activeDevice?.isQuarantined 
              ? '🚫 This account is quarantined. You cannot talk to them until the quarantine is lifted.' 
              : enforcement?.blacklisted ? 'You are blacklisted — chat disabled' : 'Account quarantined — chat disabled'}
          </span>
        </div>
      )}
      {!isBlocked && isSlowChat && (
        <div className="enforcement-input-banner" style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 6, padding: '6px 12px', margin: '0 0 6px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: '0.75rem', color: '#fbbf24' }}>
          <AlertTriangle size={12} />
          <span>⚠️ This account is in mutual contact with an affected victim. Slow Mode (30s cooldown) is active to prevent potential spread.</span>
          {activeCooldown > 0 && <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>⏳ {activeCooldown}s</span>}
        </div>
      )}

      {/* Target enforcement warning banner */}
      {!isBlocked && activeDevice?.blastRadiusTier === 3 && (
        <div className="chat-warning-bar" style={{ borderRadius: 6, margin: '0 0 6px' }}>
          <AlertTriangle size={14} />
          <span>⚠️ This user is compromised — chat restricted</span>
        </div>
      )}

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
          <button className="btn-send-files" onClick={handleSendFiles} disabled={isSending || isBlocked}>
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
          disabled={isInputDisabled}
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
          disabled={isInputDisabled}
          title="Send clipboard text"
        >
          <ClipboardPaste size={20} />
        </button>

        <button
          type="button"
          className={`btn-icon ${isSpoiler ? 'text-accent' : 'text-muted'}`}
          onClick={() => setIsSpoiler(!isSpoiler)}
          disabled={isInputDisabled}
          title="Mark as spoiler"
        >
          <EyeOff size={18} />
        </button>

        <button
          type="button"
          className={`btn-icon ${showExpiry ? 'text-accent' : 'text-muted'}`}
          onClick={() => setShowExpiry(!showExpiry)}
          disabled={isInputDisabled}
          title="Set auto-delete timer"
        >
          <Clock size={18} />
        </button>

        {showExpiry && (
          <select 
            className="expiry-select" 
            value={expiresIn} 
            onChange={(e) => { setExpiresIn(Number(e.target.value)); setShowExpiry(false); }}
            disabled={isInputDisabled}
          >
            {EXPIRY_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        )}

        <div className="input-wrapper">
          <textarea
            id="chat-input-textarea"
            className="chat-textarea scrollbar-hide"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={isBlocked ? "Chat disabled" : (isSlowChat && activeCooldown > 0) ? `Slow mode: wait ${activeCooldown}s...` : "Type a message..."}
            disabled={isInputDisabled}
            rows={1}
          />
        </div>

        <button
          type="submit"
          className="btn-send text-accent"
          disabled={!text.trim() || isInputDisabled}
          title="Send"
        >
          <Send size={20} />
        </button>
      </form>
    </div>
  );
};
