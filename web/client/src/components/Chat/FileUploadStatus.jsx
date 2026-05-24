import React from 'react';
import { Upload, CheckCircle, XCircle, X, Loader } from 'lucide-react';
import './FileUploadStatus.css';

export const FileUploadStatus = ({ status, onDismiss }) => {
  if (!status) return null;

  const { state, fileName, progress, error } = status;

  return (
    <div className={`file-upload-status ${state}`}>
      <div className="upload-status-content">
        {state === 'uploading' && (
          <>
            <div className="upload-icon spinning">
              <Loader size={16} />
            </div>
            <div className="upload-info">
              <span className="upload-filename" title={fileName}>{fileName}</span>
              <div className="upload-progress-bar">
                <div
                  className="upload-progress-fill"
                  style={{ width: `${progress || 0}%` }}
                />
              </div>
              <span className="upload-percent">{progress || 0}%</span>
            </div>
          </>
        )}

        {state === 'success' && (
          <>
            <CheckCircle size={16} className="upload-icon success" />
            <span className="upload-filename">{fileName} sent</span>
          </>
        )}

        {state === 'error' && (
          <>
            <XCircle size={16} className="upload-icon error" />
            <div className="upload-error-info">
              <span className="upload-error-text">{error}</span>
            </div>
          </>
        )}
      </div>

      {(state === 'error' || state === 'success') && (
        <button className="upload-dismiss" onClick={onDismiss}>
          <X size={14} />
        </button>
      )}
    </div>
  );
};
