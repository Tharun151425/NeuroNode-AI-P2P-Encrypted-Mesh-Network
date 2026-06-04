import React, { useState } from 'react';
import { AlertTriangle, Shield, X, Download } from 'lucide-react';
import { submitScriptReport, getVirtualIp } from '../../services/api';
import './EnforcementPopup.css';

/**
 * ScriptWarningPopup — Shows when another user sends suspicious script files.
 * Allows the recipient to "Trust & Allow" or "Block & Report".
 */
export const ScriptWarningPopup = ({ data, onDismiss }) => {
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);

  if (!data) return null;

  const handleBlockReport = async () => {
    setReporting(true);
    try {
      const myIp = getVirtualIp();
      await submitScriptReport(
        myIp,
        data.senderIp,
        data.files || [],
        `User reported for sending ${data.files?.length || 0} suspicious script files`
      );
      setReported(true);
    } catch (e) {
      console.error('Failed to submit report:', e);
    } finally {
      setReporting(false);
    }
  };

  if (reported) {
    return (
      <div className="enforcement-banner enforcement-slowchat" style={{ borderColor: '#22c55e' }}>
        <button className="enforcement-banner-dismiss" onClick={onDismiss}>×</button>
        <div className="enforcement-banner-header">
          <Shield size={20} />
          <h3>Report Submitted</h3>
        </div>
        <p className="enforcement-banner-body">
          Your report about {data.senderName} has been sent to the admin for review.
          The admin will verify and take action if necessary.
        </p>
      </div>
    );
  }

  return (
    <div className="enforcement-banner enforcement-slowchat">
      <button className="enforcement-banner-dismiss" onClick={onDismiss}>×</button>
      <div className="enforcement-banner-header">
        <AlertTriangle size={20} />
        <h3>Suspicious Files Detected</h3>
      </div>
      <p className="enforcement-banner-body">
        ⚠️ <strong>{data.senderName}</strong> is sending suspicious script files.
      </p>
      <div className="script-files-list">
        {(data.files || []).slice(0, 5).map((f, i) => (
          <div key={i} className="script-file-item">
            <span className="script-file-icon">📄</span>
            <span className="script-file-name">{f.filename}</span>
          </div>
        ))}
        {(data.files || []).length > 5 && (
          <div className="script-file-item" style={{ opacity: 0.6 }}>
            +{data.files.length - 5} more files
          </div>
        )}
      </div>
      <div className="script-actions">
        <button className="script-btn trust" onClick={onDismiss}>
          ✓ Trust & Allow
        </button>
        <button className="script-btn report" onClick={handleBlockReport} disabled={reporting}>
          {reporting ? '...' : '🚫 Block & Report'}
        </button>
      </div>
    </div>
  );
};
