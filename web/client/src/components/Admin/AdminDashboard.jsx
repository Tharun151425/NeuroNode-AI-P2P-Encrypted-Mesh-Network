import React, { useState, useEffect, useRef } from 'react';
import { getAdminStats, getAdminTraffic, resetLastHour, getAdminReports, adminReportAction, getAdminIncidents } from '../../services/api';
import { useAnomaly } from '../../hooks/useAnomaly';
import { useSocket } from '../../hooks/useSocket';
import {
  BarChart3, Users, MessageSquare, FileText, Shield,
  AlertTriangle, Clock, Wifi, Server, Activity, RefreshCw,
  Brain, Zap, Lock, Eye, Trash2, CheckCircle, XCircle, Bot, RotateCcw
} from 'lucide-react';
import './AdminDashboard.css';

const COLORS = ['#00F0FF', '#7000FF', '#22c55e', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#06b6d4'];

export const AdminDashboard = () => {
  const [stats, setStats] = useState(null);
  const [traffic, setTraffic] = useState([]);
  const [reports, setReports] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [isResetting, setIsResetting] = useState(false);
  const intervalRef = useRef(null);

  const { scores, mlOnline, detectionMode, quarantineAlerts, threatReports, atRiskIps } = useAnomaly();
  const { socket } = useSocket();
  const [resetResult, setResetResult] = useState(null);

  const fetchData = async () => {
    try {
      const [statsData, trafficData, reportsData, incidentsData] = await Promise.all([
        getAdminStats(),
        getAdminTraffic(200),
        getAdminReports(),
        getAdminIncidents()
      ]);
      setStats(statsData);
      setTraffic(Array.isArray(trafficData) ? trafficData : []);
      setReports(Array.isArray(reportsData) ? reportsData : []);
      setIncidents(Array.isArray(incidentsData) ? incidentsData : []);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleResetLastHour = async () => {
    if (!window.confirm('Are you sure you want to clear the last hour of data?\n\nThis will:\n• Clear all enforcement (blacklists, quarantines, slow chat)\n• Remove bot accounts created in the last hour\n• Delete recent traffic events\n• Resolve all active attack incidents')) return;
    setIsResetting(true);
    setResetResult(null);
    try {
      const result = await resetLastHour();
      setResetResult(result);
      await fetchData();
      setTimeout(() => setResetResult(null), 8000);
    } catch (e) {
      alert('Failed to reset: ' + e.message);
    } finally {
      setIsResetting(false);
    }
  };

  const handleReportAction = async (id, action) => {
    try {
      await adminReportAction(id, action, 'Processed from dashboard');
      await fetchData();
    } catch (e) {
      alert('Action failed: ' + e.message);
    }
  };

  useEffect(() => {
    fetchData();
    if (autoRefresh) {
      intervalRef.current = setInterval(fetchData, 10000);
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [autoRefresh]);

  // Auto-refresh when enforcement resets
  useEffect(() => {
    if (!socket) return;
    const handleReset = () => {
      setTimeout(fetchData, 1000);
    };
    socket.on('enforcement:reset', handleReset);
    return () => socket.off('enforcement:reset', handleReset);
  }, [socket]);

  if (loading) return <div className="admin-loading">Loading admin dashboard...</div>;
  if (error) return <div className="admin-error">Error: {error}</div>;
  if (!stats) return null;

  const { overview, userStats, hourlyDistribution, messageTypes, traffic: trafficSummary } = stats;
  const maxHourly = Math.max(...(hourlyDistribution || [1]), 1);
  const anomalyRate = trafficSummary.total > 0
    ? ((trafficSummary.anomalous / trafficSummary.total) * 100).toFixed(1) : '0.0';

  const atRiskCount = atRiskIps instanceof Set ? atRiskIps.size : 0;

  return (
    <div className="admin-dashboard scrollbar-hide">
      {/* Header */}
      <div className="admin-header">
        <div className="admin-title">
          <Shield size={24} />
          <div>
            <h1>NeuroNode Admin</h1>
            <p className="admin-subtitle">Network Security & Analytics Dashboard</p>
          </div>
        </div>
        <div className="admin-actions">
          <button
            className={`btn-auto-refresh ${autoRefresh ? 'active' : ''}`}
            onClick={() => setAutoRefresh(!autoRefresh)}
          >
            <RefreshCw size={14} className={autoRefresh ? 'spin' : ''} />
            {autoRefresh ? 'Live' : 'Paused'}
          </button>
          <button
            className="btn-danger-outline"
            onClick={handleResetLastHour}
            disabled={isResetting}
            title="Clear all enforcement, remove bot accounts from last hour, resolve incidents, restore network to clean state"
          >
            <RotateCcw size={14} className={isResetting ? 'spin' : ''} />
            {isResetting ? 'Recalibrating...' : '🔄 Reset & Recalibrate'}
          </button>
          <span className="uptime-badge">
            <Server size={12} /> Uptime: {formatUptime(stats.serverUptime)}
          </span>
        </div>
      </div>

      {/* ML Engine Status Bar */}
      <div className="ml-status-bar glass-panel">
        <div className="ml-status-item">
          <Brain size={16} />
          <span>Engine: <strong>{mlOnline ? 'Isolation Forest + ST-GNN' : detectionMode === 'rule_based' ? 'Rule-Based Fallback' : detectionMode}</strong></span>
          <span className={`status-dot-sm ${mlOnline ? 'online' : 'offline'}`} />
        </div>
        <div className="ml-status-item">
          <Eye size={16} />
          <span>Monitoring: <strong>{scores.length} nodes</strong></span>
        </div>
        <div className="ml-status-item">
          <Zap size={16} />
          <span>Flagged: <strong>{scores.filter(s => s.score > 0.5).length}</strong></span>
        </div>
        <div className="ml-status-item">
          <Lock size={16} />
          <span>Quarantined: <strong>{quarantineAlerts.length}</strong></span>
        </div>
        {atRiskCount > 0 && (
          <div className="ml-status-item warning">
            <AlertTriangle size={16} />
            <span>At Risk: <strong>{atRiskCount}</strong></span>
          </div>
        )}
      </div>

      {/* Overview Cards */}
      <div className="admin-cards">
        <StatCard icon={<Users />} label="Total Devices" value={overview.totalDevices} accent="#00F0FF" />
        <StatCard icon={<Wifi />} label="Online Now" value={overview.onlineCount} accent="#22c55e" />
        <StatCard icon={<MessageSquare />} label="Messages" value={overview.totalMessages} accent="#7000FF" />
        <StatCard icon={<FileText />} label="Files Transferred" value={overview.totalFiles} accent="#f59e0b" />
        <StatCard icon={<Shield />} label="Anomaly Rate" value={`${anomalyRate}%`} accent={parseFloat(anomalyRate) > 10 ? '#ef4444' : '#22c55e'} />
        <StatCard icon={<AlertTriangle />} label="Quarantined" value={overview.quarantined} accent={overview.quarantined > 0 ? '#ef4444' : '#22c55e'} />
      </div>

      {/* Reset Result Toast */}
      {resetResult && (
        <div className="reset-result-toast glass-panel">
          <CheckCircle size={16} />
          <span>
            ✅ Network reset complete — {resetResult.devicesDeleted || 0} bot account{(resetResult.devicesDeleted || 0) !== 1 ? 's' : ''} removed, {resetResult.trafficDeleted || 0} traffic events cleared. All enforcement lifted.
          </span>
        </div>
      )}

      {/* 🤖 AI Network Summary — Always Visible */}
      <div className="admin-chart-card glass-panel ai-summary-section">
        <h3><Brain size={16} /> 🤖 AI Network Intelligence Summary</h3>
        <div className="ai-summary-content">
          <AISummaryText
            stats={stats}
            quarantineAlerts={quarantineAlerts}
            scores={scores}
            anomalyRate={anomalyRate}
            atRiskCount={atRiskCount}
            incidents={incidents}
            reports={reports}
          />
        </div>
      </div>

      {/* 💥 Blast Radius Visualization */}
      {(quarantineAlerts.length > 0 || scores.some(s => s.score > 0.5)) && (
        <div className="admin-chart-card glass-panel blast-radius-section">
          <h3><Zap size={16} /> 💥 Blast Radius — Enforcement Cascade</h3>
          <div className="blast-tier-cards">
            <div className="blast-tier-card tier-1">
              <div className="blast-tier-label">☠ Tier 1</div>
              <div className="blast-tier-count">{scores.filter(s => s.score > 0.95).length}</div>
              <div className="blast-tier-desc">Blacklisted</div>
            </div>
            <div className="blast-tier-card tier-2">
              <div className="blast-tier-label">🔒 Tier 2</div>
              <div className="blast-tier-count">{quarantineAlerts.length}</div>
              <div className="blast-tier-desc">Quarantined</div>
            </div>
            <div className="blast-tier-card tier-3">
              <div className="blast-tier-label">⚠ Tier 3</div>
              <div className="blast-tier-count">{atRiskCount}</div>
              <div className="blast-tier-desc">Slow Chat</div>
            </div>
            <div className="blast-tier-card tier-4">
              <div className="blast-tier-label">⚡ Tier 4</div>
              <div className="blast-tier-count">{scores.filter(s => s.score > 0.3 && s.score <= 0.5).length}</div>
              <div className="blast-tier-desc">Warning</div>
            </div>
          </div>
        </div>
      )}

      {/* xAI Threat Intelligence Reports */}
      {(threatReports.length > 0 || quarantineAlerts.length > 0) && (
        <div className="admin-chart-card glass-panel threat-reports-section">
          <h3><Brain size={16} /> xAI Threat Intelligence Reports</h3>
          {quarantineAlerts.length > 0 ? quarantineAlerts.map((alert, i) => (
            <div key={i} className="threat-report-card">
              <div className="threat-report-header">
                <div className="threat-ip">
                  <Lock size={14} />
                  <span className="text-mono">{alert.ip}</span>
                </div>
                <div className="threat-meta">
                  <span className={`threat-type-badge ${alert.type || 'unknown'}`}>
                    {alert.type || 'unknown'}
                  </span>
                  <span className="threat-score">
                    {(alert.score * 100).toFixed(0)}%
                  </span>
                </div>
              </div>
              {alert.threatReport && (
                <p className="threat-report-body">{alert.threatReport}</p>
              )}
              <div className="threat-report-footer">
                <span className="text-muted">{new Date(alert.timestamp).toLocaleString()}</span>
              </div>
            </div>
          )) : threatReports.map((report, i) => (
            <div key={i} className="threat-report-card">
              <div className="threat-report-header">
                <div className="threat-ip">
                  <AlertTriangle size={14} />
                  <span className="text-mono">{report.ip}</span>
                </div>
                <div className="threat-meta">
                  <span className={`threat-type-badge ${report.type || 'unknown'}`}>
                    {report.type || 'unknown'}
                  </span>
                  <span className="threat-score">
                    {((report.score || 0) * 100).toFixed(0)}%
                  </span>
                </div>
              </div>
              <p className="threat-report-body">{report.report}</p>
              <div className="threat-report-footer">
                <span className="text-muted">{report.timestamp ? new Date(report.timestamp).toLocaleString() : ''}</span>
              </div>
            </div>
          ))}
          {quarantineAlerts.length === 0 && threatReports.length === 0 && (
            <p className="no-threats">No active threats detected. All nodes operating normally.</p>
          )}
        </div>
      )}

      {/* Anomaly Scores Table */}
      {scores.length > 0 && (
        <div className="admin-chart-card glass-panel">
          <h3><Zap size={16} /> Real-Time Anomaly Scores</h3>
          <div className="user-table-wrapper scrollbar-hide">
            <table className="user-table">
              <thead>
                <tr>
                  <th>IP</th>
                  <th>Score</th>
                  <th>Type</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {scores.filter(s => s.score > 0.1).sort((a, b) => b.score - a.score).map((s, i) => (
                  <tr key={i} className={s.score > 0.9 ? 'quarantined-row' : s.score > 0.7 ? 'warning-row' : ''}>
                    <td className="text-mono">{s.ip}</td>
                    <td>
                      <div className="inline-score-bar">
                        <div className="inline-score-fill" style={{
                          width: `${Math.max(s.score * 100, 3)}%`,
                          background: s.score > 0.9 ? '#ef4444' : s.score > 0.6 ? '#f97316' : s.score > 0.3 ? '#f59e0b' : '#22c55e'
                        }} />
                        <span>{(s.score * 100).toFixed(1)}%</span>
                      </div>
                    </td>
                    <td><span className={`event-type-badge ${s.type || ''}`}>{s.type || 'normal'}</span></td>
                    <td>{s.score > 0.95 ? '☠ Blacklisted' : s.score > 0.85 ? '🔒 Quarantined' : s.score > 0.6 ? '⚠ Suspicious' : '● Normal'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Charts Row */}
      <div className="admin-charts-row">
        <div className="admin-chart-card glass-panel">
          <h3><Clock size={16} /> Message Activity (24h)</h3>
          <div className="hourly-chart">
            {(hourlyDistribution || Array(24).fill(0)).map((count, hour) => (
              <div key={hour} className="hourly-bar-wrapper" title={`${hour}:00 - ${count} messages`}>
                <div
                  className="hourly-bar"
                  style={{
                    height: `${(count / maxHourly) * 100}%`,
                    background: `linear-gradient(180deg, #00F0FF, #7000FF)`
                  }}
                />
                <span className="hourly-label">{hour}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="admin-chart-card glass-panel">
          <h3><BarChart3 size={16} /> Message Types</h3>
          <div className="type-breakdown">
            <TypeBar label="Chat" count={messageTypes.chat} total={overview.totalMessages} color="#00F0FF" />
            <TypeBar label="Clipboard" count={messageTypes.clipboard} total={overview.totalMessages} color="#7000FF" />
            <TypeBar label="System" count={messageTypes.system} total={overview.totalMessages} color="#f59e0b" />
          </div>
        </div>
      </div>

      {/* User Activity Table */}
      <div className="admin-chart-card glass-panel">
        <h3><Users size={16} /> Peer Activity</h3>
        <div className="user-table-wrapper scrollbar-hide">
          <table className="user-table">
            <thead>
              <tr>
                <th>User</th>
                <th>IP</th>
                <th>Status</th>
                <th>Msgs Sent</th>
                <th>Msgs Recv</th>
                <th>Files</th>
                <th>Last Seen</th>
              </tr>
            </thead>
            <tbody>
              {(userStats || []).map((user, i) => (
                <tr key={user.ip} className={user.isQuarantined ? 'quarantined-row' : ''}>
                  <td>
                    <div className="user-cell">
                      <div className="user-avatar-sm" style={{ background: user.avatarColor || COLORS[i % COLORS.length] }}>
                        {(user.displayName || '?').charAt(0).toUpperCase()}
                      </div>
                      <span>{user.displayName || 'Unknown'}</span>
                    </div>
                  </td>
                  <td className="text-mono">{user.ip}</td>
                  <td>
                    {user.isQuarantined ? (
                      <span className="status-badge danger">Quarantined</span>
                    ) : user.isOnline ? (
                      <span className="status-badge success">Online</span>
                    ) : (
                      <span className="status-badge offline">Offline</span>
                    )}
                  </td>
                  <td>{user.messagesSent}</td>
                  <td>{user.messagesReceived}</td>
                  <td>{user.filesSent + user.filesReceived}</td>
                  <td className="text-muted">{user.lastSeen ? new Date(user.lastSeen).toLocaleString() : 'Never'}</td>
                </tr>
              ))}
              {(!userStats || userStats.length === 0) && (
                <tr><td colSpan="7" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>No peer activity yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Reports & Incidents */}
      <div className="admin-charts-row">
        <div className="admin-chart-card glass-panel">
          <h3><Shield size={16} /> User Reports ({reports.filter(r => r.status === 'pending').length} Pending)</h3>
          <div className="reports-list scrollbar-hide">
            {reports.length === 0 ? (
              <p className="no-data">No user reports.</p>
            ) : (
              reports.map(report => (
                <div key={report.id} className="report-card">
                  <div className="report-header">
                    <span className={`status-badge ${report.status}`}>{report.status}</span>
                    <span className="text-muted">{new Date(report.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="report-body">
                    <p><strong>Reporter:</strong> {report.reporterName || report.reporterIp}</p>
                    <p><strong>Target:</strong> {report.reportedName || report.reportedIp}</p>
                    <p><strong>Reason:</strong> {report.reason}</p>
                    {report.llmSummary && (
                      <div className="report-llm-summary">
                        <Brain size={14} /> <span>{report.llmSummary}</span>
                      </div>
                    )}
                  </div>
                  {report.status === 'pending' && (
                    <div className="report-actions">
                      <button className="btn-success" onClick={() => handleReportAction(report.id, 'dismiss')}>
                        <CheckCircle size={14} /> Dismiss
                      </button>
                      <button className="btn-danger" onClick={() => handleReportAction(report.id, 'blacklist')}>
                        <XCircle size={14} /> Blacklist Target
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="admin-chart-card glass-panel">
          <h3><AlertTriangle size={16} /> Attack Incidents ({incidents.filter(i => i.status === 'active').length} Active)</h3>
          <div className="reports-list scrollbar-hide">
            {incidents.length === 0 ? (
              <p className="no-data">No recorded attack incidents.</p>
            ) : (
              incidents.map(inc => (
                <div key={inc.id} className="report-card">
                  <div className="report-header">
                    <span className={`status-badge ${inc.status === 'active' ? 'danger' : 'success'}`}>{inc.status}</span>
                    <span className="text-muted">{new Date(inc.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="report-body">
                    <p><strong>Type:</strong> <span className="threat-type-badge">{inc.attackType}</span></p>
                    <p><strong>Attacker:</strong> {inc.hackerName || inc.hackerIp}</p>
                    <p><strong>Target:</strong> {inc.targetName || inc.targetIp || 'Network'}</p>
                    {inc.llmSummary && (
                      <div className="report-llm-summary">
                        <Brain size={14} /> <span>{inc.llmSummary}</span>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Traffic Log */}
      <div className="admin-chart-card glass-panel">
        <h3><Activity size={16} /> Recent Traffic Events ({traffic.length})</h3>
        <div className="traffic-log scrollbar-hide">
          {traffic.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '20px' }}>
              No traffic events recorded.
            </p>
          ) : (
            <table className="traffic-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Source</th>
                  <th>Dest</th>
                  <th>Type</th>
                  <th>Size</th>
                  <th>Entropy</th>
                  <th>Anomaly</th>
                </tr>
              </thead>
              <tbody>
                {traffic.slice(0, 50).map((evt, i) => (
                  <tr key={i} className={evt.isAnomalous ? 'anomalous-row' : ''}>
                    <td className="text-mono text-muted">{new Date(evt.timestamp).toLocaleTimeString()}</td>
                    <td className="text-mono">{evt.sourceIp || '-'}</td>
                    <td className="text-mono">{evt.destIp || '-'}</td>
                    <td><span className={`event-type-badge ${evt.eventType}`}>{evt.eventType}</span></td>
                    <td>{evt.payloadSize ? formatBytes(evt.payloadSize) : '-'}</td>
                    <td className={evt.entropy > 7 ? 'text-danger' : evt.entropy > 5 ? 'text-warning-subtle' : 'text-muted'}>
                      {evt.entropy != null ? evt.entropy.toFixed(2) : '-'}
                    </td>
                    <td>{evt.isAnomalous ? <span className="anomaly-flag">⚠ {evt.anomalyType || 'anomaly'}</span> : <span className="text-muted">-</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── Helper Components ──────────────────────────────────────────────────────

const StatCard = ({ icon, label, value, accent }) => (
  <div className="stat-card glass-panel">
    <div className="stat-card-icon" style={{ color: accent }}>{icon}</div>
    <div className="stat-card-value" style={{ color: accent }}>{value}</div>
    <div className="stat-card-label">{label}</div>
  </div>
);

const TypeBar = ({ label, count, total, color }) => {
  const pct = total > 0 ? (count / total) * 100 : 0;
  return (
    <div className="type-bar-row">
      <span className="type-label">{label}</span>
      <div className="type-bar-track">
        <div className="type-bar-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="type-count">{count}</span>
    </div>
  );
};

function formatUptime(seconds) {
  if (!seconds) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ─── AI Summary Component — Always visible, context-aware ───────────────────

const AISummaryText = ({ stats, quarantineAlerts, scores, anomalyRate, atRiskCount, incidents, reports }) => {
  if (!stats) return <p className="ai-summary-loading">Analyzing network telemetry...</p>;

  const { overview } = stats;
  const activeIncidents = (incidents || []).filter(i => i.status === 'active');
  const pendingReports = (reports || []).filter(r => r.status === 'pending');
  const flaggedNodes = scores.filter(s => s.score > 0.5);
  const hasActiveAttack = quarantineAlerts.length > 0 || activeIncidents.length > 0;

  // Generate contextual summary
  if (hasActiveAttack) {
    const primaryAlert = quarantineAlerts[0];
    const primaryIncident = activeIncidents[0];
    const attackType = primaryIncident?.attackType || primaryAlert?.type || 'cyber attack';
    const hackerName = primaryIncident?.hackerName || 'unknown attacker';
    const targetName = primaryIncident?.targetName || primaryAlert?.ip || 'network';

    return (
      <div className="ai-summary-alert">
        <div className="ai-summary-status danger">
          <AlertTriangle size={14} />
          <span>THREAT DETECTED</span>
        </div>
        <p className="ai-summary-text">
          <strong>⚠️ Active {attackType.toUpperCase()} attack detected.</strong> Threat actor "{hackerName}" is targeting "{targetName}". 
          The Neural Pipeline has identified {flaggedNodes.length} flagged node{flaggedNodes.length !== 1 ? 's' : ''} with 
          anomaly rate at {anomalyRate}%. Automated enforcement cascade has been triggered — 
          {quarantineAlerts.length} quarantined, {atRiskCount} at-risk contacts placed under monitoring. 
          {pendingReports.length > 0 ? ` ${pendingReports.length} user report${pendingReports.length !== 1 ? 's' : ''} pending admin review.` : ''}
          {' '}Blast radius analysis shows {atRiskCount} first-layer contacts affected with slow chat restrictions.
        </p>
        {primaryIncident?.llmSummary && (
          <div className="ai-summary-llm-detail">
            <span className="ai-summary-llm-label">🤖 Detailed Analysis</span>
            <p>{primaryIncident.llmSummary}</p>
          </div>
        )}
      </div>
    );
  }

  // Normal operation
  return (
    <div className="ai-summary-normal">
      <div className="ai-summary-status healthy">
        <Shield size={14} />
        <span>NETWORK HEALTHY</span>
      </div>
      <p className="ai-summary-text">
        Network operating normally. <strong>{overview.onlineCount}</strong> peer{overview.onlineCount !== 1 ? 's' : ''} online across {overview.totalDevices} registered devices. 
        <strong> {overview.totalMessages.toLocaleString()}</strong> messages exchanged, <strong>{overview.totalFiles}</strong> files transferred. 
        Anomaly rate at <strong>{anomalyRate}%</strong> — {parseFloat(anomalyRate) < 5 ? 'within normal parameters' : 'slightly elevated, monitoring'}. 
        {flaggedNodes.length > 0 
          ? ` ${flaggedNodes.length} node${flaggedNodes.length !== 1 ? 's' : ''} flagged for elevated activity — under continuous monitoring by Isolation Forest + ST-GNN detection engine.`
          : ' All nodes showing healthy behavioral patterns. No anomalies detected by the Neural Pipeline.'
        }
        {pendingReports.length > 0 && ` ${pendingReports.length} pending user report${pendingReports.length !== 1 ? 's' : ''} awaiting admin review.`}
      </p>
    </div>
  );
};
