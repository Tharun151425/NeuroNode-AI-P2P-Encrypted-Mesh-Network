import React, { useState, useEffect, useRef } from 'react';
import { getAdminStats, getAdminTraffic } from '../../services/api';
import {
  BarChart3, Users, MessageSquare, FileText, Shield,
  AlertTriangle, Clock, Wifi, Server, Activity, RefreshCw
} from 'lucide-react';
import './AdminDashboard.css';

const COLORS = ['#00F0FF', '#7000FF', '#22c55e', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#06b6d4'];

export const AdminDashboard = () => {
  const [stats, setStats] = useState(null);
  const [traffic, setTraffic] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const intervalRef = useRef(null);

  const fetchData = async () => {
    try {
      const [statsData, trafficData] = await Promise.all([
        getAdminStats(),
        getAdminTraffic(200)
      ]);
      setStats(statsData);
      setTraffic(Array.isArray(trafficData) ? trafficData : []);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    if (autoRefresh) {
      intervalRef.current = setInterval(fetchData, 10000);
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [autoRefresh]);

  if (loading) return <div className="admin-loading">Loading admin dashboard...</div>;
  if (error) return <div className="admin-error">Error: {error}</div>;
  if (!stats) return null;

  const { overview, userStats, hourlyDistribution, messageTypes, traffic: trafficSummary } = stats;
  const maxHourly = Math.max(...(hourlyDistribution || [1]), 1);
  const anomalyRate = trafficSummary.total > 0
    ? ((trafficSummary.anomalous / trafficSummary.total) * 100).toFixed(1) : '0.0';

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
          <span className="uptime-badge">
            <Server size={12} /> Uptime: {formatUptime(stats.serverUptime)}
          </span>
        </div>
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

      {/* Charts Row */}
      <div className="admin-charts-row">
        {/* Hourly Distribution */}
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

        {/* Message Type Breakdown */}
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

      {/* Traffic Log */}
      <div className="admin-chart-card glass-panel">
        <h3><Activity size={16} /> Recent Traffic Events ({traffic.length})</h3>
        <div className="traffic-log scrollbar-hide">
          {traffic.length === 0 ? (
            <p style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '20px' }}>
              No traffic events recorded. Traffic is logged when messages are sent between peers.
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
                    <td>{evt.isAnomalous ? <span className="anomaly-flag">!! {evt.anomalyType || 'anomaly'}</span> : <span className="text-muted">-</span>}</td>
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
