import React, { useRef, useEffect, useState, useCallback } from 'react';
import * as d3 from 'd3';
import { useAnomaly } from '../../hooks/useAnomaly';
import { useDevices } from '../../hooks/useDevices';
import { getNetworkEdges, resetLastHour, resetEnforcement } from '../../services/api';
import { useSocket } from '../../hooks/useSocket';
import { Brain, Shield, AlertTriangle, Wifi, Zap, RotateCcw, RefreshCw } from 'lucide-react';
import './NetworkGraph.css';

export const NetworkGraph = () => {
  const svgRef = useRef(null);
  const containerRef = useRef(null);
  const { devices, onlineDevices, refresh: refreshDevices } = useDevices();
  const { scores, mlOnline, detectionMode, quarantineAlerts, atRiskIps, getReportForIp } = useAnomaly();
  const [selectedNode, setSelectedNode] = useState(null);
  const [communicationEdges, setCommunicationEdges] = useState([]);
  const [isResetting, setIsResetting] = useState(false);
  const { socket } = useSocket();

  // Fetch real communication edges
  const fetchEdges = useCallback(async () => {
    try {
      const edges = await getNetworkEdges();
      setCommunicationEdges(edges);
    } catch (err) {
      console.error('Failed to fetch network edges:', err);
    }
  }, []);

  useEffect(() => {
    fetchEdges();
    const interval = setInterval(fetchEdges, 15000);
    return () => clearInterval(interval);
  }, [fetchEdges]);

  // Listen for enforcement:reset to refresh everything
  useEffect(() => {
    if (!socket) return;
    const handleReset = () => {
      setCommunicationEdges([]);
      setTimeout(() => {
        refreshDevices();
        fetchEdges();
      }, 500);
    };
    socket.on('enforcement:reset', handleReset);
    return () => socket.off('enforcement:reset', handleReset);
  }, [socket, refreshDevices, fetchEdges]);

  // Reset handler
  const handleReset = async () => {
    if (!window.confirm('Reset the network? This will:\n• Clear all enforcement (blacklists, quarantines, slow chat)\n• Remove bot accounts created in the last hour\n• Resolve all active incidents\n• Restore graph to clean state')) return;
    setIsResetting(true);
    try {
      await resetLastHour();
      setCommunicationEdges([]);
      setSelectedNode(null);
      setTimeout(async () => {
        await refreshDevices();
        await fetchEdges();
        setIsResetting(false);
      }, 1000);
    } catch (e) {
      alert('Reset failed: ' + e.message);
      setIsResetting(false);
    }
  };

  useEffect(() => {
    if (!svgRef.current || !containerRef.current) return;

    const container = containerRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    d3.select(svgRef.current).selectAll('*').remove();

    const svg = d3.select(svgRef.current)
      .attr('width', width)
      .attr('height', height);

    const defs = svg.append('defs');

    // Glow filter
    const filter = defs.append('filter').attr('id', 'glow');
    filter.append('feGaussianBlur').attr('stdDeviation', '4').attr('result', 'coloredBlur');
    const merge = filter.append('feMerge');
    merge.append('feMergeNode').attr('in', 'coloredBlur');
    merge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Pulse filter for quarantined nodes
    const pulseFilter = defs.append('filter').attr('id', 'pulseGlow');
    pulseFilter.append('feGaussianBlur').attr('stdDeviation', '8').attr('result', 'coloredBlur');
    const pulseMerge = pulseFilter.append('feMerge');
    pulseMerge.append('feMergeNode').attr('in', 'coloredBlur');
    pulseMerge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Blacklist glow filter (red/white pulse)
    const blacklistFilter = defs.append('filter').attr('id', 'blacklistGlow');
    blacklistFilter.append('feGaussianBlur').attr('stdDeviation', '12').attr('result', 'coloredBlur');
    const blacklistMerge = blacklistFilter.append('feMerge');
    blacklistMerge.append('feMergeNode').attr('in', 'coloredBlur');
    blacklistMerge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Active talking glow
    const activeFilter = defs.append('filter').attr('id', 'activeGlow');
    activeFilter.append('feGaussianBlur').attr('stdDeviation', '6').attr('result', 'coloredBlur');
    const activeMerge = activeFilter.append('feMerge');
    activeMerge.append('feMergeNode').attr('in', 'coloredBlur');
    activeMerge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Server glow
    const serverFilter = defs.append('filter').attr('id', 'serverGlow');
    serverFilter.append('feGaussianBlur').attr('stdDeviation', '5').attr('result', 'coloredBlur');
    const serverMerge = serverFilter.append('feMerge');
    serverMerge.append('feMergeNode').attr('in', 'coloredBlur');
    serverMerge.append('feMergeNode').attr('in', 'SourceGraphic');

    // Build nodes from devices
    const allDevices = Array.isArray(devices) ? devices : [];
    const now = Date.now();
    
    // Build a set of IPs that have recent communication (last 60s) for "ACTIVE" status
    const recentlyActiveIps = new Set();
    // We'll track this from edges that have high recency weight
    
    const nodes = allDevices.map(d => {
      const score = scores.find(s => s.ip === d.ip);
      const isQuarantined = d.isQuarantined || quarantineAlerts.some(a => a.ip === d.ip);
      const isBlacklisted = d.blacklisted || false;
      const nodeAtRisk = atRiskIps instanceof Set ? atRiskIps.has(d.ip) : false;
      const isOnline = d.status === 'online' || d.connected;
      const blastTier = d.blastRadiusTier || null;
      const isServer = d.isServer || false;
      const anomalyScore = score ? score.score : 0;

      return {
        id: d.ip,
        name: d.displayName || d.hostname || d.ip,
        ip: d.ip,
        isSelf: d.isSelf,
        isServer,
        isImmune: d.isImmune || isServer,
        isOnline,
        isBlacklisted: isServer ? false : isBlacklisted,
        isQuarantined: isServer ? false : isQuarantined,
        isAtRisk: isServer ? false : nodeAtRisk,
        blastRadiusTier: isServer ? null : blastTier,
        anomalyScore: isServer ? 0 : anomalyScore,
        anomalyType: score ? score.type : null,
        quarantineReason: d.quarantineReason || null,
        threatSummary: d.threatSummary || null
      };
    });

    if (nodes.length === 0) return;

    const nodeIps = new Set(nodes.map(n => n.id));
    const serverNode = nodes.find(n => n.isServer);
    const serverNodeIp = serverNode?.id;
    
    // Build links — separate server-hub edges from communication edges
    const links = [];
    const communicationPairs = new Set();
    
    // Add communication edges (node-to-node, only if they talked)
    for (const e of communicationEdges) {
      if (!nodeIps.has(e.source) || !nodeIps.has(e.target)) continue;
      const pairKey = [e.source, e.target].sort().join('::');
      communicationPairs.add(pairKey);
      links.push({
        source: e.source,
        target: e.target,
        value: e.weight || 1,
        edgeType: e.type || 'communication'
      });
    }
    
    // Add server hub edges to ALL nodes (thin dashed cyan)
    if (serverNodeIp) {
      for (const n of nodes) {
        if (n.id === serverNodeIp) continue;
        const pairKey = [serverNodeIp, n.id].sort().join('::');
        if (!communicationPairs.has(pairKey)) {
          links.push({
            source: serverNodeIp,
            target: n.id,
            value: 0.5,
            edgeType: 'hub'
          });
        }
      }
    }
    
    const maxWeight = Math.max(1, ...links.map(l => l.value));

    // IPs with enforcement
    const blacklistedIps = new Set(nodes.filter(n => n.isBlacklisted).map(n => n.id));
    const quarantinedIps = new Set(nodes.filter(n => n.isQuarantined).map(n => n.id));
    const slowChatIps = new Set(nodes.filter(n => n.blastRadiusTier === 3).map(n => n.id));
    const anomalyIps = new Set(nodes.filter(n => n.anomalyScore > 0.3 && !n.isBlacklisted && !n.isQuarantined && n.blastRadiusTier !== 3).map(n => n.id));

    // Force simulation — server in center
    const simulation = d3.forceSimulation(nodes)
      .force('link', d3.forceLink(links).id(d => d.id).distance(d => {
        const src = typeof d.source === 'object' ? d.source : nodes.find(n => n.id === d.source);
        const tgt = typeof d.target === 'object' ? d.target : nodes.find(n => n.id === d.target);
        if ((src?.isServer || tgt?.isServer) && d.edgeType === 'hub') return 280;
        return 200;
      }))
      .force('charge', d3.forceManyBody().strength(-700))
      .force('collide', d3.forceCollide().radius(65));

    // Pin server to center
    if (serverNode) {
      serverNode.fx = 0;
      serverNode.fy = 0;
    }

    // Zoom and Pan
    const zoomGroup = svg.append('g').attr('class', 'zoom-group');
    const zoom = d3.zoom()
      .scaleExtent([0.2, 4])
      .on('zoom', (event) => {
        zoomGroup.attr('transform', event.transform);
      });
    svg.call(zoom);
    svg.call(zoom.transform, d3.zoomIdentity.translate(width/2, height/2).scale(0.7));

    // ─── Draw links ─────────────────────────────────────────────────
    const link = zoomGroup.append('g')
      .selectAll('line')
      .data(links)
      .join('line')
      .attr('stroke-width', d => {
        const srcId = typeof d.source === 'object' ? d.source.id : d.source;
        const tgtId = typeof d.target === 'object' ? d.target.id : d.target;
        if (d.edgeType === 'hub') return 1;
        if (blacklistedIps.has(srcId) || blacklistedIps.has(tgtId)) return 3;
        if (quarantinedIps.has(srcId) || quarantinedIps.has(tgtId)) return 2.5;
        return 1.5 + (d.value / maxWeight) * 2.5;
      })
      .attr('stroke', d => {
        const srcId = typeof d.source === 'object' ? d.source.id : d.source;
        const tgtId = typeof d.target === 'object' ? d.target.id : d.target;
        if (blacklistedIps.has(srcId) || blacklistedIps.has(tgtId)) return 'rgba(239,68,68,0.8)';
        if (quarantinedIps.has(srcId) || quarantinedIps.has(tgtId)) return 'rgba(239,68,68,0.5)';
        if (slowChatIps.has(srcId) || slowChatIps.has(tgtId)) return 'rgba(245,158,11,0.4)';
        if (d.edgeType === 'hub') return 'rgba(0,240,255,0.12)';
        return 'rgba(0,240,255,0.45)';
      })
      .attr('stroke-dasharray', d => {
        const srcId = typeof d.source === 'object' ? d.source.id : d.source;
        const tgtId = typeof d.target === 'object' ? d.target.id : d.target;
        if (blacklistedIps.has(srcId) || blacklistedIps.has(tgtId)) return '4,4';
        if (quarantinedIps.has(srcId) || quarantinedIps.has(tgtId)) return '6,4';
        if (d.edgeType === 'hub') return '3,6';
        return 'none';
      })
      .attr('class', d => {
        const srcId = typeof d.source === 'object' ? d.source.id : d.source;
        const tgtId = typeof d.target === 'object' ? d.target.id : d.target;
        if (blacklistedIps.has(srcId) || blacklistedIps.has(tgtId)) return 'graph-link danger-link';
        if (quarantinedIps.has(srcId) || quarantinedIps.has(tgtId)) return 'graph-link quarantine-link';
        if (d.edgeType === 'hub') return 'graph-link hub-link';
        return 'graph-link comm-link';
      });

    // ─── Draw nodes ─────────────────────────────────────────────────
    const node = zoomGroup.append('g')
      .selectAll('g')
      .data(nodes)
      .join('g')
      .attr('class', d => {
        if (d.isServer) return 'graph-node server-node';
        if (d.isBlacklisted) return 'graph-node blacklisted-node';
        if (d.isQuarantined) return 'graph-node quarantined-node';
        if (d.blastRadiusTier === 3) return 'graph-node slowchat-node';
        if (d.anomalyScore > 0.3) return 'graph-node anomaly-node';
        return 'graph-node';
      })
      .call(d3.drag()
        .on('start', (event, d) => {
          if (d.isServer) return; // Don't drag server
          if (!event.active) simulation.alphaTarget(0.3).restart();
          d.fx = d.x; d.fy = d.y;
        })
        .on('drag', (event, d) => {
          if (d.isServer) return;
          d.fx = event.x; d.fy = event.y;
        })
        .on('end', (event, d) => {
          if (d.isServer) return;
          if (!event.active) simulation.alphaTarget(0);
          d.fx = null; d.fy = null;
        }))
      .on('click', (event, d) => {
        setSelectedNode(d);
      });

    // Node outer ring
    node.append('circle')
      .attr('r', d => d.isServer ? 32 : d.isBlacklisted ? 30 : d.isQuarantined ? 26 : d.isAtRisk ? 26 : 24)
      .attr('fill', 'none')
      .attr('stroke', d => getNodeColor(d))
      .attr('stroke-width', d => d.isServer ? 2.5 : d.isBlacklisted ? 4 : d.isQuarantined ? 3 : d.isAtRisk ? 2.5 : 2)
      .attr('opacity', d => d.isBlacklisted ? 1 : d.isServer ? 0.6 : d.isQuarantined ? 0.8 : 0.4)
      .attr('filter', d => {
        if (d.isServer) return 'url(#serverGlow)';
        if (d.isBlacklisted) return 'url(#blacklistGlow)';
        if (d.isQuarantined) return 'url(#pulseGlow)';
        return 'url(#glow)';
      });

    // Node shape
    node.each(function(d) {
      const el = d3.select(this);
      if (d.isServer) {
        // Server: hexagon
        const size = 26;
        const points = Array.from({length: 6}, (_, i) => {
          const angle = (i * 60 - 90) * Math.PI / 180;
          return `${Math.cos(angle) * size},${Math.sin(angle) * size}`;
        }).join(' ');
        el.append('polygon')
          .attr('points', points)
          .attr('fill', '#00F0FF')
          .attr('fill-opacity', 0.15)
          .attr('stroke', '#00F0FF')
          .attr('stroke-width', 2.5)
          .attr('filter', 'url(#serverGlow)');
      } else {
        el.append('circle')
          .attr('r', 18)
          .attr('fill', d.isBlacklisted ? '#1a0000' : getNodeColor(d))
          .attr('fill-opacity', d.isBlacklisted ? 0.8 : d.isQuarantined ? 0.3 : 0.15)
          .attr('stroke', getNodeColor(d))
          .attr('stroke-width', d.isBlacklisted ? 4 : d.isQuarantined ? 3 : d.isAtRisk ? 2.5 : 2);
      }
    });

    // Node icon
    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.35em')
      .attr('font-size', d => d.isServer ? '16px' : '14px')
      .text(d => {
        if (d.isServer) return '⬡';
        if (d.isBlacklisted) return '☠';
        if (d.isQuarantined) return '🔒';
        if (d.blastRadiusTier === 3) return '⏳';
        if (d.blastRadiusTier === 4) return '⚠';
        if (d.isAtRisk) return '⚠';
        if (d.anomalyScore > 0.3) return '◈';
        if (d.isSelf) return '◉';
        return '●';
      })
      .attr('fill', d => d.isServer ? '#00F0FF' : getNodeColor(d));

    // Node name label
    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '36px')
      .attr('font-size', '11px')
      .attr('font-family', 'var(--font-mono)')
      .attr('font-weight', '600')
      .attr('fill', d => d.isServer ? '#00F0FF' : 'var(--text-primary)')
      .text(d => {
        let label = d.name;
        if (d.isServer) label = `🖥 ${d.name}`;
        return label.length > 16 ? label.slice(0, 14) + '…' : label;
      });

    // Node status badge
    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '50px')
      .attr('font-size', '9px')
      .attr('font-family', 'var(--font-mono)')
      .attr('font-weight', '700')
      .attr('letter-spacing', '0.05em')
      .attr('fill', d => getStatusBadgeColor(d))
      .text(d => getStatusLabel(d));

    // Animation tick
    simulation.on('tick', () => {
      link
        .attr('x1', d => d.source.x)
        .attr('y1', d => d.source.y)
        .attr('x2', d => d.target.x)
        .attr('y2', d => d.target.y);
      node.attr('transform', d => `translate(${d.x},${d.y})`);
    });

    return () => simulation.stop();
  }, [devices, scores, quarantineAlerts, communicationEdges, atRiskIps]);

  function getNodeColor(d) {
    if (d.isServer) return '#00F0FF';
    if (d.isBlacklisted) return '#ef4444';
    if (d.isQuarantined) return '#ef4444';
    if (d.blastRadiusTier === 3) return '#f59e0b';
    if (d.blastRadiusTier === 4) return '#eab308';
    if (d.isAtRisk) return '#f59e0b';
    if (d.anomalyScore > 0.7) return '#f97316';
    if (d.anomalyScore > 0.3) return '#f97316';
    if (d.isSelf) return '#00F0FF';
    if (!d.isOnline) return '#64748B';
    return '#22c55e';
  }

  function getStatusLabel(d) {
    if (d.isServer) return 'SERVER';
    if (d.isBlacklisted) return '☠ BLACKLISTED';
    if (d.isQuarantined) return '🔒 QUARANTINED';
    if (d.blastRadiusTier === 3) return '⏳ SLOW CHAT';
    if (d.blastRadiusTier === 4) return '⚠ WARNING';
    if (d.isAtRisk) return '⚠ AT RISK';
    if (d.anomalyScore > 0.7) return '◈ ANOMALY';
    if (d.anomalyScore > 0.3) return '◈ SUSPICIOUS';
    if (!d.isOnline) return '○ OFFLINE';
    return '● ONLINE';
  }

  function getStatusBadgeColor(d) {
    if (d.isServer) return '#00F0FF';
    if (d.isBlacklisted) return '#ef4444';
    if (d.isQuarantined) return '#ef4444';
    if (d.blastRadiusTier === 3) return '#f59e0b';
    if (d.blastRadiusTier === 4) return '#eab308';
    if (d.isAtRisk) return '#f59e0b';
    if (d.anomalyScore > 0.3) return '#f97316';
    if (!d.isOnline) return '#64748B';
    return '#22c55e';
  }

  // Get threat report for selected node
  const selectedReport = selectedNode ? getReportForIp(selectedNode.ip) : null;
  const selectedQuarantine = selectedNode ? quarantineAlerts.find(a => a.ip === selectedNode.ip) : null;
  const reportText = selectedQuarantine?.threatReport || selectedReport?.report || selectedNode?.threatSummary || null;

  // Build tier label for info panel
  function getTierLabel(d) {
    if (!d) return '';
    if (d.isServer) return '🖥 SERVER — Network Hub (Immune)';
    if (d.isBlacklisted) return '☠ BLACKLISTED — Threat Actor';
    if (d.isQuarantined) return '🔒 QUARANTINED — Under Attack';
    if (d.blastRadiusTier === 3) return '⏳ SLOW CHAT — Contact of Victim';
    if (d.blastRadiusTier === 4) return '⚠ WARNING — Extended Contact';
    if (d.isAtRisk) return '⚠ AT RISK — Blast Radius';
    if (d.anomalyScore > 0.7) return '◈ ANOMALY — High Score';
    if (d.anomalyScore > 0.3) return '◈ SUSPICIOUS — Monitoring';
    if (d.isOnline) return '● ONLINE — Normal';
    return '○ OFFLINE';
  }

  function getAnomalyBarColor(score) {
    if (score >= 0.90) return '#ef4444';
    if (score >= 0.60) return '#f97316';
    if (score >= 0.30) return '#f59e0b';
    return '#22c55e';
  }

  return (
    <div className="network-graph-container" ref={containerRef}>
      {/* Status Bar */}
      <div className="graph-status-bar glass-panel">
        <div className="status-item">
          <Brain size={14} />
          <span>AI: {mlOnline ? '🧠 Neural' : '📏 Rules'}</span>
          <span className={`status-dot-small ${mlOnline ? 'online' : 'offline'}`} />
        </div>
        <div className="status-item">
          <Wifi size={14} />
          <span>Nodes: {onlineDevices.length}</span>
        </div>
        {scores.filter(s => s.score > 0.3).length > 0 && (
          <div className="status-item warning-item">
            <Zap size={14} />
            <span>{scores.filter(s => s.score > 0.3).length} flagged</span>
          </div>
        )}
        <button
          className={`graph-reset-btn ${isResetting ? 'resetting' : ''}`}
          onClick={handleReset}
          disabled={isResetting}
          title="Reset network — clear all enforcement, remove bot accounts, restore clean state"
        >
          <RotateCcw size={13} className={isResetting ? 'spin' : ''} />
          <span>{isResetting ? 'Resetting...' : 'Reset Network'}</span>
        </button>
      </div>

      <svg ref={svgRef} className="network-svg" />

      {/* Selected Node Info Panel */}
      {selectedNode && (
        <div className={`node-info-panel glass-panel ${selectedNode.isBlacklisted ? 'blacklisted-panel' : selectedNode.isServer ? 'server-panel' : selectedNode.isQuarantined ? 'quarantine-panel' : ''}`}>
          <button className="close-btn" onClick={() => setSelectedNode(null)}>×</button>
          <h4>{selectedNode.isServer ? '🖥 ' : ''}{selectedNode.name}</h4>
          <div className="info-row">
            <span className="label">IP</span>
            <span className="value text-mono">{selectedNode.ip}</span>
          </div>
          <div className="info-row">
            <span className="label">Status</span>
            <span className={`value ${selectedNode.isBlacklisted ? 'text-danger' : selectedNode.isQuarantined ? 'text-danger' : selectedNode.isServer ? 'text-cyan' : selectedNode.blastRadiusTier === 3 ? 'text-warning' : selectedNode.isOnline ? 'text-success' : 'text-muted'}`}>
              {getTierLabel(selectedNode)}
            </span>
          </div>
          {!selectedNode.isServer && (
            <div className="info-row">
              <span className="label">Anomaly Score</span>
              <div className="score-bar-container">
                <div
                  className="score-bar"
                  style={{
                    width: `${Math.max(selectedNode.anomalyScore * 100, 2)}%`,
                    background: getAnomalyBarColor(selectedNode.anomalyScore)
                  }}
                />
                <span className="score-text">{(selectedNode.anomalyScore * 100).toFixed(1)}%</span>
              </div>
            </div>
          )}
          {selectedNode.isServer && (
            <div className="info-row">
              <span className="label">Protection</span>
              <span className="value text-cyan">🛡 Immune — Cannot be affected</span>
            </div>
          )}
          {selectedNode.anomalyType && (
            <div className="info-row">
              <span className="label">Threat Type</span>
              <span className="value threat-badge">{selectedNode.anomalyType}</span>
            </div>
          )}
          {selectedNode.blastRadiusTier && (
            <div className="info-row">
              <span className="label">Blast Radius</span>
              <span className={`value tier-badge tier-${selectedNode.blastRadiusTier}`}>
                Tier {selectedNode.blastRadiusTier}
              </span>
            </div>
          )}
          {/* xAI Threat Report */}
          {reportText && (
            <div className="threat-report-section">
              <span className="label">🤖 AI Threat Report</span>
              <p className="threat-report-text">{reportText}</p>
            </div>
          )}
        </div>
      )}

      {/* Quarantine Alerts */}
      {quarantineAlerts.map((alert, i) => (
        <div key={i} className="quarantine-alert-banner" style={{ top: `${60 + i * 48}px` }}>
          <AlertTriangle size={16} />
          <span>🚨 <strong>{alert.ip}</strong> quarantined — {alert.type || 'anomaly'} ({(alert.score * 100).toFixed(0)}%)</span>
        </div>
      ))}

      {/* Legend */}
      <div className="graph-legend glass-panel">
        <div className="legend-title">Node Status</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#00F0FF'}} />Server (Immune)</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#22c55e'}} />Online</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#f97316'}} />Anomaly</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#f59e0b'}} />Slow Chat</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#ef4444'}} />Quarantined</div>
        <div className="legend-item"><span className="legend-dot blacklisted-legend-dot" />Blacklisted</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#64748B'}} />Offline</div>
        <div className="legend-divider" />
        <div className="legend-title">Edge Type</div>
        <div className="legend-item"><span className="legend-line hub-legend" />Server Hub</div>
        <div className="legend-item"><span className="legend-line comm-legend" />Communication</div>
        <div className="legend-item"><span className="legend-line danger-legend" />Threat</div>
      </div>
    </div>
  );
};
