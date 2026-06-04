import React, { useRef, useEffect, useState } from 'react';
import * as d3 from 'd3';
import { useAnomaly } from '../../hooks/useAnomaly';
import { useDevices } from '../../hooks/useDevices';
import { getNetworkEdges } from '../../services/api';
import { Brain, Shield, AlertTriangle, Wifi, Zap } from 'lucide-react';
import './NetworkGraph.css';

export const NetworkGraph = () => {
  const svgRef = useRef(null);
  const containerRef = useRef(null);
  const { devices, onlineDevices } = useDevices();
  const { scores, mlOnline, detectionMode, quarantineAlerts, atRiskIps, getReportForIp } = useAnomaly();
  const [selectedNode, setSelectedNode] = useState(null);
  const [communicationEdges, setCommunicationEdges] = useState([]);

  // Fetch real communication edges
  useEffect(() => {
    const fetchEdges = async () => {
      try {
        const edges = await getNetworkEdges();
        setCommunicationEdges(edges);
      } catch (err) {
        console.error('Failed to fetch network edges:', err);
      }
    };
    fetchEdges();
    const interval = setInterval(fetchEdges, 15000);
    return () => clearInterval(interval);
  }, []);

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

    // Build nodes from devices
    const allDevices = Array.isArray(devices) ? devices : [];
    const nodes = allDevices.map(d => {
      const score = scores.find(s => s.ip === d.ip);
      const isQuarantined = d.isQuarantined || quarantineAlerts.some(a => a.ip === d.ip);
      const isBlacklisted = d.blacklisted || false;
      const nodeAtRisk = atRiskIps instanceof Set ? atRiskIps.has(d.ip) : false;
      const isOnline = d.status === 'online' || d.connected;
      const blastTier = d.blastRadiusTier || null;

      return {
        id: d.ip,
        name: d.displayName || d.hostname || d.ip,
        ip: d.ip,
        isSelf: d.isSelf,
        isServer: d.isServer || false,
        isOnline,
        isBlacklisted,
        isQuarantined,
        isAtRisk: nodeAtRisk,
        blastRadiusTier: blastTier,
        anomalyScore: score ? score.score : 0,
        anomalyType: score ? score.type : null
      };
    });

    if (nodes.length === 0) return;

    const nodeIps = new Set(nodes.map(n => n.id));
    const links = communicationEdges
      .filter(e => nodeIps.has(e.source) && nodeIps.has(e.target))
      .map(e => ({
        source: e.source,
        target: e.target,
        value: e.weight || 1,
        edgeType: e.type || 'communication'
      }));
    const maxWeight = Math.max(1, ...links.map(l => l.value));

    // IPs with enforcement
    const blacklistedIps = new Set(nodes.filter(n => n.isBlacklisted).map(n => n.id));
    const quarantinedIps = new Set(nodes.filter(n => n.isQuarantined).map(n => n.id));
    const selfDeviceIp = nodes.find(n => n.isSelf)?.id;

    // Force simulation
    const simulation = d3.forceSimulation(nodes)
      .force('link', d3.forceLink(links).id(d => d.id).distance(150))
      .force('charge', d3.forceManyBody().strength(-400))
      .force('collide', d3.forceCollide().radius(50));

    // Zoom and Pan
    const zoomGroup = svg.append('g').attr('class', 'zoom-group');
    const zoom = d3.zoom()
      .scaleExtent([0.2, 4])
      .on('zoom', (event) => {
        zoomGroup.attr('transform', event.transform);
      });
    svg.call(zoom);

    // Initial zoom state - center and fit
    svg.call(zoom.transform, d3.zoomIdentity.translate(width/2, height/2).scale(0.8));

    // Draw links — color edges based on enforcement
    const link = zoomGroup.append('g')
      .selectAll('line')
      .data(links)
      .join('line')
      .attr('stroke-width', d => {
        const srcId = typeof d.source === 'object' ? d.source.id : d.source;
        const tgtId = typeof d.target === 'object' ? d.target.id : d.target;
        if (blacklistedIps.has(srcId) || blacklistedIps.has(tgtId)) return 3;
        if (quarantinedIps.has(srcId) || quarantinedIps.has(tgtId)) return 2.5;
        return d.edgeType === 'hub' ? 1.5 : 1 + (d.value / maxWeight) * 3;
      })
      .attr('stroke', d => {
        const srcId = typeof d.source === 'object' ? d.source.id : d.source;
        const tgtId = typeof d.target === 'object' ? d.target.id : d.target;
        if (blacklistedIps.has(srcId) || blacklistedIps.has(tgtId)) return 'rgba(239,68,68,0.8)';
        if (quarantinedIps.has(srcId) || quarantinedIps.has(tgtId)) return 'rgba(239,68,68,0.5)';
        if (srcId === selfDeviceIp || tgtId === selfDeviceIp) return 'rgba(0,240,255,0.25)'; // Server edges
        return 'rgba(0,240,255,0.5)';
      })
      .attr('stroke-dasharray', d => {
        const srcId = typeof d.source === 'object' ? d.source.id : d.source;
        const tgtId = typeof d.target === 'object' ? d.target.id : d.target;
        if (blacklistedIps.has(srcId) || blacklistedIps.has(tgtId)) return '4,4';
        if (srcId === selfDeviceIp || tgtId === selfDeviceIp) return '6,4'; // Server edges
        return 'none';
      })
      .attr('class', d => {
        const srcId = typeof d.source === 'object' ? d.source.id : d.source;
        const tgtId = typeof d.target === 'object' ? d.target.id : d.target;
        if (blacklistedIps.has(srcId) || blacklistedIps.has(tgtId)) return 'graph-link danger-link';
        return 'graph-link';
      });

    // Draw nodes
    const node = zoomGroup.append('g')
      .selectAll('g')
      .data(nodes)
      .join('g')
      .attr('class', d => `graph-node ${d.isBlacklisted ? 'blacklisted-node' : ''}`)
      .call(d3.drag()
        .on('start', (event, d) => {
          if (!event.active) simulation.alphaTarget(0.3).restart();
          d.fx = d.x; d.fy = d.y;
        })
        .on('drag', (event, d) => {
          d.fx = event.x; d.fy = event.y;
        })
        .on('end', (event, d) => {
          if (!event.active) simulation.alphaTarget(0);
          d.fx = null; d.fy = null;
        }))
      .on('click', (event, d) => {
        setSelectedNode(d);
      });

    // Node outer ring
    node.append('circle')
      .attr('r', d => d.isServer ? 28 : d.isBlacklisted ? 30 : d.isQuarantined ? 26 : d.isAtRisk ? 26 : 24)
      .attr('fill', 'none')
      .attr('stroke', d => getNodeColor(d))
      .attr('stroke-width', d => d.isBlacklisted ? 4 : d.isQuarantined ? 3 : d.isAtRisk ? 2.5 : 2)
      .attr('opacity', d => d.isBlacklisted ? 1 : d.isQuarantined ? 0.8 : 0.4)
      .attr('filter', d => d.isBlacklisted ? 'url(#blacklistGlow)' : d.isQuarantined ? 'url(#pulseGlow)' : 'url(#glow)');

    // Node shape
    node.each(function(d) {
      const el = d3.select(this);
      if (d.isServer) {
        const size = 22;
        const points = Array.from({length: 6}, (_, i) => {
          const angle = (i * 60 - 90) * Math.PI / 180;
          return `${Math.cos(angle) * size},${Math.sin(angle) * size}`;
        }).join(' ');
        el.append('polygon')
          .attr('points', points)
          .attr('fill', getNodeColor(d))
          .attr('fill-opacity', 0.2)
          .attr('stroke', getNodeColor(d))
          .attr('stroke-width', 2.5);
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
      .attr('font-size', '14px')
      .text(d => {
        if (d.isServer) return '⬡';
        if (d.isBlacklisted) return '☠';
        if (d.isQuarantined) return '🔒';
        if (d.blastRadiusTier === 3) return '⚠';
        if (d.isAtRisk) return '⚠';
        if (d.isSelf) return '◉';
        return '●';
      })
      .attr('fill', d => getNodeColor(d));

    // Node label
    node.append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '36px')
      .attr('font-size', '11px')
      .attr('font-family', 'var(--font-mono)')
      .attr('fill', 'var(--text-muted)')
      .text(d => {
        let label = d.isServer ? `🖥 ${d.name}` : d.name;
        if (d.isBlacklisted) label = `☠ ${d.name}`;
        if (d.isQuarantined) label = `🔒 ${d.name}`;
        if (d.blastRadiusTier === 3) label = `⚠ ${d.name}`;
        return label.length > 16 ? label.slice(0, 14) + '…' : label;
      });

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
    if (d.isBlacklisted) return '#ef4444';  // Tier 1: Red glow on black
    if (d.isQuarantined) return '#ef4444';  // Tier 2: Bright red
    if (d.blastRadiusTier === 3) return '#f59e0b'; // Tier 3: Yellow
    if (d.blastRadiusTier === 4) return '#eab308'; // Tier 4: Light yellow
    if (d.isAtRisk) return '#f59e0b';
    if (d.anomalyScore > 0.7) return '#f59e0b';
    if (d.isSelf) return '#00F0FF';
    if (!d.isOnline) return '#64748B';
    return '#22c55e';
  }

  // Get threat report for selected node
  const selectedReport = selectedNode ? getReportForIp(selectedNode.ip) : null;
  const selectedQuarantine = selectedNode ? quarantineAlerts.find(a => a.ip === selectedNode.ip) : null;
  const reportText = selectedQuarantine?.threatReport || selectedReport?.report || null;

  // Build tier label
  function getTierLabel(d) {
    if (!d) return '';
    if (d.isBlacklisted) return '☠ BLACKLISTED — Threat Actor';
    if (d.isQuarantined) return '🔒 QUARANTINED — Under Attack';
    if (d.blastRadiusTier === 3) return '⚠ SLOW CHAT — Collateral Damage';
    if (d.blastRadiusTier === 4) return '⚡ WARNING — Contacts Compromised';
    if (d.isAtRisk) return '⚠ At Risk';
    if (d.isOnline) return '● Online';
    return '○ Offline';
  }

  function getAnomalyBarColor(score) {
    if (score >= 0.90) return '#ef4444'; // Red
    if (score >= 0.60) return '#f97316'; // Orange
    if (score >= 0.30) return '#f59e0b'; // Yellow
    return '#22c55e'; // Green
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
          <div className="status-item">
            <Zap size={14} />
            <span>{scores.filter(s => s.score > 0.3).length} monitored</span>
          </div>
        )}
      </div>

      <svg ref={svgRef} className="network-svg" />

      {/* Selected Node Info Panel */}
      {selectedNode && (
        <div className={`node-info-panel glass-panel ${selectedNode.isBlacklisted ? 'blacklisted-panel' : ''}`}>
          <button className="close-btn" onClick={() => setSelectedNode(null)}>×</button>
          <h4>{selectedNode.name}</h4>
          <div className="info-row">
            <span className="label">IP</span>
            <span className="value text-mono">{selectedNode.ip}</span>
          </div>
          <div className="info-row">
            <span className="label">Status</span>
            <span className={`value ${selectedNode.isBlacklisted ? 'text-danger' : selectedNode.isQuarantined ? 'text-danger' : selectedNode.blastRadiusTier === 3 ? 'text-warning' : selectedNode.isOnline ? 'text-success' : 'text-muted'}`}>
              {getTierLabel(selectedNode)}
            </span>
          </div>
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
        <div key={i} className="quarantine-alert-banner">
          <AlertTriangle size={16} />
          <span>🚨 <strong>{alert.ip}</strong> quarantined — {alert.type || 'anomaly'} ({(alert.score * 100).toFixed(0)}%)</span>
        </div>
      ))}

      {/* Legend */}
      <div className="graph-legend glass-panel">
        <div className="legend-item"><span className="legend-dot" style={{background: '#00F0FF'}} />You (⬡=Server)</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#22c55e'}} />Normal</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#f59e0b'}} />Slow Chat / Suspicious</div>
        <div className="legend-item"><span className="legend-dot" style={{background: '#ef4444'}} />Quarantined</div>
        <div className="legend-item"><span className="legend-dot blacklisted-legend-dot" />Blacklisted</div>
      </div>
    </div>
  );
};
